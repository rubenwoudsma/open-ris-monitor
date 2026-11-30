"""Synchronize docs/backlog/roadmap_issues.yml to GitHub Milestones, Labels, and Issues."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import os
from pathlib import Path
import re
from typing import Any
from urllib.parse import quote

import requests
import yaml

MARKER_TEMPLATE = "<!-- roadmap-key: {key} -->"
MARKER_RE = re.compile(r"<!--\s*roadmap-key:\s*([A-Za-z0-9_-]+)\s*-->")
HEX_COLOR_RE = re.compile(r"^[0-9a-fA-F]{6}$")
GITHUB_API_BASE = "https://api.github.com"
CLOSED_STATUSES = frozenset({"completed", "completed_in_phase_1"})


@dataclass(frozen=True)
class LabelSpec:
    name: str
    color: str
    description: str


@dataclass(frozen=True)
class MilestoneSpec:
    id: str
    title: str
    description: str


@dataclass(frozen=True)
class IssueSpec:
    key: str
    title: str
    milestone_id: str
    status: str
    labels: tuple[str, ...]
    summary: str
    evidence: tuple[str, ...]
    acceptance_criteria: tuple[str, ...]
    closes_legacy_issues: tuple[int, ...] = ()


@dataclass(frozen=True)
class BacklogSpec:
    repository: str
    labels: tuple[LabelSpec, ...]
    milestones: tuple[MilestoneSpec, ...]
    issues: tuple[IssueSpec, ...]


def _require_str(mapping: dict[str, Any], field: str, context: str) -> str:
    value = mapping.get(field)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"Missing or invalid '{field}' in {context}")
    return value.strip()


def _require_str_list(mapping: dict[str, Any], field: str, context: str) -> tuple[str, ...]:
    value = mapping.get(field)
    if not isinstance(value, list) or not all(
        isinstance(item, str) and item.strip() for item in value
    ):
        raise ValueError(f"Expected non-empty string list for '{field}' in {context}")
    return tuple(item.strip() for item in value)


def load_backlog(path: Path) -> BacklogSpec:
    """Load and validate the structured roadmap backlog YAML file."""
    if not path.exists():
        raise FileNotFoundError(f"Backlog file not found: {path}")

    raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError(f"Expected YAML mapping in {path}")

    repository = _require_str(raw, "repository", str(path))
    if "/" not in repository:
        raise ValueError(f"Repository must be 'owner/name', got: {repository}")

    raw_labels = raw.get("labels")
    if not isinstance(raw_labels, list):
        raise ValueError("Expected 'labels' list in backlog")

    labels: list[LabelSpec] = []
    seen_labels: set[str] = set()
    for index, item in enumerate(raw_labels):
        if not isinstance(item, dict):
            raise ValueError(f"Invalid label entry at index {index}")
        name = _require_str(item, "name", f"labels[{index}]")
        color = _require_str(item, "color", f"labels[{index}]").lstrip("#").lower()
        if not HEX_COLOR_RE.match(color):
            raise ValueError(f"Invalid hex color '{color}' for label '{name}'")
        description = _require_str(item, "description", f"labels[{index}]")
        if len(description) > 100:
            raise ValueError(
                f"Label '{name}' description exceeds GitHub 100-char limit ({len(description)})"
            )
        if name in seen_labels:
            raise ValueError(f"Duplicate label name: {name}")
        seen_labels.add(name)
        labels.append(LabelSpec(name=name, color=color, description=description))

    raw_milestones = raw.get("milestones")
    if not isinstance(raw_milestones, list):
        raise ValueError("Expected 'milestones' list in backlog")

    milestones: list[MilestoneSpec] = []
    milestones_by_id: dict[str, MilestoneSpec] = {}
    for index, item in enumerate(raw_milestones):
        if not isinstance(item, dict):
            raise ValueError(f"Invalid milestone entry at index {index}")
        milestone_id = _require_str(item, "id", f"milestones[{index}]")
        title = _require_str(item, "title", f"milestones[{index}]")
        description = _require_str(item, "description", f"milestones[{index}]")
        if milestone_id in milestones_by_id:
            raise ValueError(f"Duplicate milestone id: {milestone_id}")
        spec = MilestoneSpec(id=milestone_id, title=title, description=description)
        milestones.append(spec)
        milestones_by_id[milestone_id] = spec

    raw_issues = raw.get("issues")
    if not isinstance(raw_issues, list) or not raw_issues:
        raise ValueError("Expected non-empty 'issues' list in backlog")

    issues: list[IssueSpec] = []
    seen_keys: set[str] = set()
    for index, item in enumerate(raw_issues):
        if not isinstance(item, dict):
            raise ValueError(f"Invalid issue entry at index {index}")
        context = f"issues[{index}]"
        key = _require_str(item, "key", context)
        if key in seen_keys:
            raise ValueError(f"Duplicate issue key: {key}")
        seen_keys.add(key)

        title = _require_str(item, "title", context)
        milestone_id = _require_str(item, "milestone", context)
        if milestone_id not in milestones_by_id:
            raise ValueError(f"Unknown milestone '{milestone_id}' in issue {key}")

        status = _require_str(item, "status", context)
        if status not in {"open", *CLOSED_STATUSES}:
            raise ValueError(f"Unsupported status '{status}' in issue {key}")

        issue_labels = _require_str_list(item, "labels", context)
        unknown_labels = [label for label in issue_labels if label not in seen_labels]
        if unknown_labels:
            raise ValueError(f"Unknown labels {unknown_labels} in issue {key}")

        summary = _require_str(item, "summary", context)
        evidence = _require_str_list(item, "evidence", context)
        criteria = _require_str_list(item, "acceptance_criteria", context)
        raw_legacy = item.get("closes_legacy_issues", [])
        if not isinstance(raw_legacy, list) or not all(
            isinstance(num, int) and num > 0 for num in raw_legacy
        ):
            raise ValueError(
                f"Expected positive integer list for 'closes_legacy_issues' in {context}"
            )
        issues.append(
            IssueSpec(
                key=key,
                title=title,
                milestone_id=milestone_id,
                status=status,
                labels=issue_labels,
                summary=summary,
                evidence=evidence,
                acceptance_criteria=criteria,
                closes_legacy_issues=tuple(raw_legacy),
            )
        )

    return BacklogSpec(
        repository=repository,
        labels=tuple(labels),
        milestones=tuple(milestones),
        issues=tuple(issues),
    )


def render_issue_body(issue: IssueSpec) -> str:
    """Render deterministic GitHub Markdown with an embedded idempotency marker."""
    marker = MARKER_TEMPLATE.format(key=issue.key)
    evidence_lines = "\n".join(f"- {line}" for line in issue.evidence)
    checkbox = "x" if issue.status in CLOSED_STATUSES else " "
    criteria_lines = "\n".join(f"- [{checkbox}] {line}" for line in issue.acceptance_criteria)
    return (
        f"{marker}\n"
        f"## Summary\n\n"
        f"{issue.summary}\n\n"
        f"## Evidence & Context\n\n"
        f"{evidence_lines}\n\n"
        f"## Acceptance Criteria\n\n"
        f"{criteria_lines}\n\n"
        f"---\n"
        f"*Tracked via `docs/backlog/roadmap_issues.yml` (`{issue.key}`).*\n"
    )


def extract_roadmap_key(title: str | None, body: str | None) -> str | None:
    """Extract a roadmap key from an existing GitHub issue body or title prefix."""
    if body:
        match = MARKER_RE.search(body)
        if match:
            return match.group(1)
    if title:
        prefix_match = re.match(r"^\[([A-Za-z0-9_-]+)\]", title.strip())
        if prefix_match:
            return prefix_match.group(1)
    return None


def _paginate_get(
    session: requests.Session,
    url: str,
    *,
    params: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    page = 1
    base_params = dict(params or {})
    while True:
        response = session.get(
            url,
            params={**base_params, "per_page": 100, "page": page},
            timeout=30,
        )
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, list) or not payload:
            break
        records.extend(item for item in payload if isinstance(item, dict))
        if len(payload) < 100:
            break
        page += 1
    return records


def sync_backlog(
    backlog: BacklogSpec,
    *,
    repo_override: str | None = None,
    apply: bool = False,
    include_completed: bool = False,
    token: str | None = None,
    session: requests.Session | None = None,
    api_base: str = GITHUB_API_BASE,
) -> dict[str, Any]:
    """Preview or apply GitHub Labels, Milestones, and Issues synchronization."""
    repository = repo_override or backlog.repository
    selected_issues = [
        issue for issue in backlog.issues if include_completed or issue.status == "open"
    ]

    actions: list[dict[str, str]] = []
    if not apply:
        for label in backlog.labels:
            actions.append({"kind": "label", "key": label.name, "action": "ensure"})
        for milestone in backlog.milestones:
            actions.append({"kind": "milestone", "key": milestone.id, "action": "ensure"})
        for issue in selected_issues:
            desired_state = "closed" if issue.status in CLOSED_STATUSES else "open"
            actions.append(
                {
                    "kind": "issue",
                    "key": issue.key,
                    "title": issue.title,
                    "milestone": issue.milestone_id,
                    "state": desired_state,
                    "action": "would_sync",
                }
            )
        return {
            "mode": "dry-run",
            "repository": repository,
            "labels_total": len(backlog.labels),
            "milestones_total": len(backlog.milestones),
            "issues_selected": len(selected_issues),
            "actions": actions,
        }

    auth_token = (
        token or os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or ""
    ).strip()
    if not auth_token:
        raise RuntimeError(
            "GITHUB_TOKEN (or GH_TOKEN) environment variable is required when --apply is set."
        )

    client = session or requests.Session()
    client.headers.update(
        {
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {auth_token}",
            "X-GitHub-Api-Version": "2022-11-28",
        }
    )
    repo_url = f"{api_base.rstrip('/')}/repos/{repository}"

    existing_labels = {
        str(item["name"]): item
        for item in _paginate_get(client, f"{repo_url}/labels")
        if "name" in item
    }
    for label in backlog.labels:
        existing = existing_labels.get(label.name)
        payload = {
            "name": label.name,
            "color": label.color,
            "description": label.description,
        }
        if existing is None:
            resp = client.post(f"{repo_url}/labels", json=payload, timeout=30)
            resp.raise_for_status()
            actions.append({"kind": "label", "key": label.name, "action": "created"})
        elif (
            str(existing.get("color", "")).lower() != label.color
            or str(existing.get("description") or "") != label.description
        ):
            encoded_label = quote(label.name, safe="")
            resp = client.patch(f"{repo_url}/labels/{encoded_label}", json=payload, timeout=30)
            resp.raise_for_status()
            actions.append({"kind": "label", "key": label.name, "action": "updated"})
        else:
            actions.append({"kind": "label", "key": label.name, "action": "unchanged"})

    existing_milestones = {
        str(item["title"]): item
        for item in _paginate_get(client, f"{repo_url}/milestones", params={"state": "all"})
        if "title" in item
    }
    milestone_numbers: dict[str, int] = {}
    for milestone in backlog.milestones:
        existing = existing_milestones.get(milestone.title)
        payload = {"title": milestone.title, "description": milestone.description}
        if existing is None:
            resp = client.post(f"{repo_url}/milestones", json=payload, timeout=30)
            resp.raise_for_status()
            created = resp.json()
            milestone_numbers[milestone.id] = int(created["number"])
            actions.append({"kind": "milestone", "key": milestone.id, "action": "created"})
        else:
            number = int(existing["number"])
            milestone_numbers[milestone.id] = number
            if str(existing.get("description") or "") != milestone.description:
                resp = client.patch(f"{repo_url}/milestones/{number}", json=payload, timeout=30)
                resp.raise_for_status()
                actions.append({"kind": "milestone", "key": milestone.id, "action": "updated"})
            else:
                actions.append({"kind": "milestone", "key": milestone.id, "action": "unchanged"})

    raw_issues = _paginate_get(client, f"{repo_url}/issues", params={"state": "all"})
    existing_issues_by_key: dict[str, dict[str, Any]] = {}
    existing_issues_by_number: dict[int, dict[str, Any]] = {}
    for item in raw_issues:
        if "pull_request" in item:
            continue
        if "number" in item:
            existing_issues_by_number[int(item["number"])] = item
        found_key = extract_roadmap_key(
            str(item.get("title") or ""),
            str(item.get("body") or ""),
        )
        if found_key and found_key not in existing_issues_by_key:
            existing_issues_by_key[found_key] = item

    resolved_issue_numbers: dict[str, int] = {}
    for issue in selected_issues:
        body = render_issue_body(issue)
        milestone_number = milestone_numbers[issue.milestone_id]
        desired_state = "closed" if issue.status in CLOSED_STATUSES else "open"
        existing = existing_issues_by_key.get(issue.key)

        if existing is None:
            create_payload: dict[str, Any] = {
                "title": issue.title,
                "body": body,
                "labels": list(issue.labels),
                "milestone": milestone_number,
            }
            resp = client.post(f"{repo_url}/issues", json=create_payload, timeout=30)
            resp.raise_for_status()
            created_issue = resp.json()
            issue_number = int(created_issue["number"])
            resolved_issue_numbers[issue.key] = issue_number
            if desired_state == "closed":
                close_resp = client.patch(
                    f"{repo_url}/issues/{issue_number}",
                    json={"state": "closed"},
                    timeout=30,
                )
                close_resp.raise_for_status()
            actions.append(
                {
                    "kind": "issue",
                    "key": issue.key,
                    "title": issue.title,
                    "milestone": issue.milestone_id,
                    "state": desired_state,
                    "action": f"created (#{issue_number})",
                }
            )
            continue

        issue_number = int(existing["number"])
        resolved_issue_numbers[issue.key] = issue_number
        existing_label_names = sorted(
            str(lbl["name"])
            for lbl in (existing.get("labels") or [])
            if isinstance(lbl, dict) and "name" in lbl
        )
        existing_milestone_num = (
            int(existing["milestone"]["number"])
            if isinstance(existing.get("milestone"), dict) and "number" in existing["milestone"]
            else None
        )
        needs_update = (
            str(existing.get("title") or "") != issue.title
            or str(existing.get("body") or "").strip() != body.strip()
            or existing_label_names != sorted(issue.labels)
            or existing_milestone_num != milestone_number
            or str(existing.get("state") or "open") != desired_state
        )
        if needs_update:
            patch_payload: dict[str, Any] = {
                "title": issue.title,
                "body": body,
                "labels": list(issue.labels),
                "milestone": milestone_number,
                "state": desired_state,
            }
            resp = client.patch(
                f"{repo_url}/issues/{issue_number}",
                json=patch_payload,
                timeout=30,
            )
            resp.raise_for_status()
            action_label = f"updated (#{issue_number})"
        else:
            action_label = f"unchanged (#{issue_number})"

        actions.append(
            {
                "kind": "issue",
                "key": issue.key,
                "title": issue.title,
                "milestone": issue.milestone_id,
                "state": desired_state,
                "action": action_label,
            }
        )

    if include_completed:
        for issue in selected_issues:
            if issue.status not in CLOSED_STATUSES or not issue.closes_legacy_issues:
                continue
            orm_num = resolved_issue_numbers.get(issue.key)
            orm_ref = f"#{orm_num}" if orm_num else issue.key
            for legacy_num in issue.closes_legacy_issues:
                legacy_item = existing_issues_by_number.get(legacy_num)
                if legacy_item is None:
                    continue
                if str(legacy_item.get("state") or "open") == "open":
                    comment_body = (
                        f"Afgerond en opgeleverd als onderdeel van **{issue.key}** ({orm_ref}, "
                        f"*{issue.title}*) in release **v2.0.0**.\n\n"
                        f"{issue.summary}\n"
                    )
                    comment_resp = client.post(
                        f"{repo_url}/issues/{legacy_num}/comments",
                        json={"body": comment_body},
                        timeout=30,
                    )
                    comment_resp.raise_for_status()
                    close_resp = client.patch(
                        f"{repo_url}/issues/{legacy_num}",
                        json={"state": "closed", "state_reason": "completed"},
                        timeout=30,
                    )
                    close_resp.raise_for_status()
                    actions.append(
                        {
                            "kind": "legacy_issue",
                            "key": f"#{legacy_num}",
                            "action": f"closed_by_{issue.key}",
                        }
                    )
                else:
                    actions.append(
                        {
                            "kind": "legacy_issue",
                            "key": f"#{legacy_num}",
                            "action": "unchanged",
                        }
                    )

        for milestone in backlog.milestones:
            milestone_issues = [i for i in backlog.issues if i.milestone_id == milestone.id]
            if not milestone_issues:
                continue
            desired_ms_state = (
                "closed" if all(i.status != "open" for i in milestone_issues) else "open"
            )
            existing_ms = existing_milestones.get(milestone.title)
            current_ms_state = str((existing_ms or {}).get("state") or "open")
            if current_ms_state != desired_ms_state:
                ms_num = milestone_numbers[milestone.id]
                resp = client.patch(
                    f"{repo_url}/milestones/{ms_num}",
                    json={"state": desired_ms_state},
                    timeout=30,
                )
                resp.raise_for_status()

    return {
        "mode": "apply",
        "repository": repository,
        "labels_total": len(backlog.labels),
        "milestones_total": len(backlog.milestones),
        "issues_selected": len(selected_issues),
        "actions": actions,
    }


def format_markdown_summary(report: dict[str, Any]) -> str:
    """Format a concise Markdown report for CLI output and GitHub Step Summaries."""
    lines = [
        "## Roadmap Issue Sync Summary",
        "",
        f"- **Mode:** `{report['mode']}`",
        f"- **Repository:** `{report['repository']}`",
        f"- **Labels:** `{report['labels_total']}`",
        f"- **Milestones:** `{report['milestones_total']}`",
        f"- **Issues processed:** `{report['issues_selected']}`",
        "",
        "| Key | Milestone | Desired State | Action | Title |",
        "| --- | --- | --- | --- | --- |",
    ]
    for item in report["actions"]:
        if item.get("kind") != "issue":
            continue
        lines.append(
            f"| `{item['key']}` | `{item['milestone']}` | `{item['state']}` | "
            f"`{item['action']}` | {item['title']} |"
        )
    return "\n".join(lines) + "\n"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse CLI arguments."""
    parser = argparse.ArgumentParser(
        description="Synchronize roadmap_issues.yml to GitHub Milestones, Labels, and Issues."
    )
    parser.add_argument(
        "--backlog",
        type=Path,
        default=Path("docs/backlog/roadmap_issues.yml"),
        help="Path to structured roadmap backlog YAML file.",
    )
    parser.add_argument(
        "--repo",
        default=None,
        help="Optional owner/repo override (defaults to repository in backlog YAML).",
    )
    mode_group = parser.add_mutually_exclusive_group()
    mode_group.add_argument(
        "--dry-run",
        dest="apply",
        action="store_false",
        help="Validate backlog and preview issue actions without calling GitHub API (default).",
    )
    mode_group.add_argument(
        "--apply",
        dest="apply",
        action="store_true",
        help="Create or update labels, milestones, and issues via GitHub REST API.",
    )
    parser.set_defaults(apply=False)
    parser.add_argument(
        "--include-completed",
        action="store_true",
        help="Also sync Phase 1 completed issues as closed GitHub issues for audit trail.",
    )
    parser.add_argument(
        "--summary-file",
        type=Path,
        default=None,
        help="Optional Markdown summary output file (defaults to $GITHUB_STEP_SUMMARY if set).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint."""
    args = parse_args(argv)
    backlog = load_backlog(args.backlog)
    report = sync_backlog(
        backlog,
        repo_override=args.repo,
        apply=bool(args.apply),
        include_completed=bool(args.include_completed),
    )
    markdown = format_markdown_summary(report)
    print(markdown)

    summary_target = args.summary_file
    if summary_target is None and os.environ.get("GITHUB_STEP_SUMMARY"):
        summary_target = Path(os.environ["GITHUB_STEP_SUMMARY"])
    if summary_target is not None:
        summary_target.parent.mkdir(parents=True, exist_ok=True)
        with summary_target.open("a", encoding="utf-8") as handle:
            handle.write(markdown)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
