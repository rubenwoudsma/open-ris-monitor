"""Tests for roadmap_issues.yml validation and idempotent GitHub issue synchronization."""

from __future__ import annotations

from pathlib import Path
from typing import Any
from urllib.parse import unquote

import pytest

from open_ris_monitor.ci.sync_issues import (
    extract_roadmap_key,
    format_markdown_summary,
    load_backlog,
    main,
    render_issue_body,
    sync_backlog,
)


class FakeGitHubResponse:
    def __init__(self, payload: Any, status_code: int = 200) -> None:
        self._payload = payload
        self.status_code = status_code

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")

    def json(self) -> Any:
        return self._payload


class FakeGitHubSession:
    """In-memory fake GitHub REST API session supporting labels, milestones, and issues."""

    def __init__(self) -> None:
        self.headers: dict[str, str] = {}
        self.labels: dict[str, dict[str, Any]] = {}
        self.milestones: list[dict[str, Any]] = []
        self.issues: list[dict[str, Any]] = []
        self.posts: list[tuple[str, dict[str, Any]]] = []
        self.patches: list[tuple[str, dict[str, Any]]] = []

    def get(
        self,
        url: str,
        *,
        params: dict[str, Any] | None = None,
        timeout: int = 30,
    ) -> FakeGitHubResponse:
        page = int((params or {}).get("page", 1))
        if page > 1:
            return FakeGitHubResponse([])
        if url.endswith("/labels"):
            return FakeGitHubResponse(list(self.labels.values()))
        if url.endswith("/milestones"):
            return FakeGitHubResponse(list(self.milestones))
        if url.endswith("/issues"):
            return FakeGitHubResponse(list(self.issues))
        raise AssertionError(f"Unexpected GET URL: {url}")

    def post(
        self,
        url: str,
        *,
        json: dict[str, Any],
        timeout: int = 30,
    ) -> FakeGitHubResponse:
        self.posts.append((url, json))
        if url.endswith("/labels"):
            record = dict(json)
            self.labels[str(record["name"])] = record
            return FakeGitHubResponse(record, 201)
        if url.endswith("/milestones"):
            record = {**json, "number": len(self.milestones) + 1}
            self.milestones.append(record)
            return FakeGitHubResponse(record, 201)
        if url.endswith("/issues"):
            milestone_num = json.get("milestone")
            record = {
                "number": len(self.issues) + 1,
                "title": json["title"],
                "body": json["body"],
                "state": "open",
                "labels": [{"name": name} for name in json.get("labels", [])],
                "milestone": {"number": milestone_num} if milestone_num is not None else None,
            }
            self.issues.append(record)
            return FakeGitHubResponse(record, 201)
        if url.endswith("/comments"):
            return FakeGitHubResponse({"id": 1, "body": json.get("body", "")}, 201)
        raise AssertionError(f"Unexpected POST URL: {url}")

    def patch(
        self,
        url: str,
        *,
        json: dict[str, Any],
        timeout: int = 30,
    ) -> FakeGitHubResponse:
        self.patches.append((url, json))
        if "/issues/" in url:
            issue_num = int(url.rsplit("/", 1)[1])
            for item in self.issues:
                if item["number"] == issue_num:
                    if "title" in json:
                        item["title"] = json["title"]
                    if "body" in json:
                        item["body"] = json["body"]
                    if "state" in json:
                        item["state"] = json["state"]
                    if "labels" in json:
                        item["labels"] = [{"name": name} for name in json["labels"]]
                    if "milestone" in json:
                        item["milestone"] = {"number": json["milestone"]}
                    return FakeGitHubResponse(item)
        if "/labels/" in url:
            label_name = unquote(url.rsplit("/", 1)[1])
            self.labels[label_name].update(json)
            return FakeGitHubResponse(self.labels[label_name])
        if "/milestones/" in url:
            milestone_num = int(url.rsplit("/", 1)[1])
            for item in self.milestones:
                if item["number"] == milestone_num:
                    item.update(json)
                    return FakeGitHubResponse(item)
        raise AssertionError(f"Unexpected PATCH URL: {url}")


def test_repository_roadmap_backlog_is_valid_and_complete() -> None:
    backlog = load_backlog(Path("docs/backlog/roadmap_issues.yml"))

    assert backlog.repository == "rubenwoudsma/open-ris-monitor"
    assert [m.id for m in backlog.milestones] == ["M1", "M2", "M3", "M4", "M5"]
    assert len(backlog.issues) == 19

    dry_run = sync_backlog(backlog, apply=False, include_completed=False)
    assert dry_run["mode"] == "dry-run"
    assert dry_run["issues_selected"] == 0

    all_dry_run = sync_backlog(backlog, apply=False, include_completed=True)
    assert all_dry_run["issues_selected"] == 19
    summary_md = format_markdown_summary(all_dry_run)
    assert "ORM-06" in summary_md
    assert "ORM-15" in summary_md


def test_sync_backlog_apply_is_idempotent_across_reruns() -> None:
    backlog = load_backlog(Path("docs/backlog/roadmap_issues.yml"))
    fake_session = FakeGitHubSession()
    # Also ensure pull requests in /issues are ignored safely.
    fake_session.issues.append(
        {
            "number": 999,
            "title": "[ORM-06] Unrelated PR",
            "body": "",
            "pull_request": {"url": "https://api.github.com/pulls/999"},
        }
    )

    first = sync_backlog(
        backlog,
        apply=True,
        include_completed=True,
        token="test-token",
        session=fake_session,  # type: ignore[arg-type]
    )
    created_issue_actions = [a for a in first["actions"] if a["kind"] == "issue"]
    assert len(created_issue_actions) == 19
    assert all(a["action"].startswith("created (") for a in created_issue_actions)

    posts_after_first = len(fake_session.posts)
    second = sync_backlog(
        backlog,
        apply=True,
        include_completed=True,
        token="test-token",
        session=fake_session,  # type: ignore[arg-type]
    )
    second_issue_actions = [a for a in second["actions"] if a["kind"] == "issue"]
    assert len(fake_session.posts) == posts_after_first
    assert all(a["action"].startswith("unchanged (") for a in second_issue_actions)


def test_extract_roadmap_key_supports_body_marker_and_title_prefix() -> None:
    backlog = load_backlog(Path("docs/backlog/roadmap_issues.yml"))
    issue = backlog.issues[0]
    rendered = render_issue_body(issue)

    assert extract_roadmap_key("Plain title", rendered) == "ORM-01"
    assert extract_roadmap_key("[ORM-12] Search upgrade", "") == "ORM-12"
    assert extract_roadmap_key("Regular issue without key", "No marker") is None


def test_sync_issues_cli_writes_step_summary_in_dry_run(tmp_path: Path) -> None:
    summary_file = tmp_path / "step_summary.md"
    exit_code = main(
        [
            "--backlog",
            "docs/backlog/roadmap_issues.yml",
            "--dry-run",
            "--summary-file",
            str(summary_file),
        ]
    )

    assert exit_code == 0
    assert "Roadmap Issue Sync Summary" in summary_file.read_text(encoding="utf-8")


def test_sync_backlog_apply_requires_token_when_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GITHUB_TOKEN", raising=False)
    monkeypatch.delenv("GH_TOKEN", raising=False)
    backlog = load_backlog(Path("docs/backlog/roadmap_issues.yml"))

    with pytest.raises(RuntimeError, match="GITHUB_TOKEN"):
        sync_backlog(backlog, apply=True)


def test_sync_backlog_closes_resolved_legacy_issues_once_and_preserves_unrelated_open_issues() -> (
    None
):
    backlog = load_backlog(Path("docs/backlog/roadmap_issues.yml"))
    fake_session = FakeGitHubSession()
    for num, title in (
        (56, "Export Partitioning Strategy"),
        (58, "Search Index Strategy"),
        (89, "URL state voor zoek- en filterinstellingen"),
        (98, "Add optional PDF preview to document detail view"),
    ):
        fake_session.issues.append({"number": num, "title": title, "body": "", "state": "open"})

    first = sync_backlog(
        backlog,
        apply=True,
        include_completed=True,
        token="test-token",
        session=fake_session,  # type: ignore[arg-type]
    )
    legacy_actions = [a for a in first["actions"] if a["kind"] == "legacy_issue"]
    assert {a["key"]: a["action"] for a in legacy_actions} == {
        "#89": "closed_by_ORM-12",
        "#56": "closed_by_ORM-15",
        "#58": "closed_by_ORM-15",
    }
    by_num = {i["number"]: i["state"] for i in fake_session.issues}
    assert by_num[56] == "closed"
    assert by_num[58] == "closed"
    assert by_num[89] == "closed"
    assert by_num[98] == "open"

    comment_posts_first = [p for p in fake_session.posts if p[0].endswith("/comments")]
    assert len(comment_posts_first) == 3

    second = sync_backlog(
        backlog,
        apply=True,
        include_completed=True,
        token="test-token",
        session=fake_session,  # type: ignore[arg-type]
    )
    second_legacy = [a for a in second["actions"] if a["kind"] == "legacy_issue"]
    assert all(a["action"] == "unchanged" for a in second_legacy)
    comment_posts_second = [p for p in fake_session.posts if p[0].endswith("/comments")]
    assert len(comment_posts_second) == 3


def test_load_backlog_rejects_github_label_description_over_100_chars(tmp_path: Path) -> None:
    bad_yaml = tmp_path / "bad_roadmap.yml"
    bad_yaml.write_text(
        "\n".join(
            [
                "schema_version: 1",
                "repository: rubenwoudsma/open-ris-monitor",
                "labels:",
                '  - name: "phase:too-long"',
                '    color: "0969da"',
                f'    description: "{"x" * 101}"',
                "milestones:",
                "  - id: M1",
                '    title: "M1"',
                '    description: "Desc"',
                "issues:",
                "  - key: ORM-01",
                '    title: "[ORM-01] Test"',
                "    milestone: M1",
                "    status: open",
                '    labels: ["phase:too-long"]',
                '    summary: "Summary"',
                '    evidence: ["Ev"]',
                '    acceptance_criteria: ["Ac"]',
            ]
        ),
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="100-char limit"):
        load_backlog(bad_yaml)
