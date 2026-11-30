"""Milestone M2 tests covering ORM-06 through ORM-10 contracts and lineage."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any

from jsonschema import validate
import pytest

from open_ris_monitor.exporters.validate_exports import validate_json_file, validate_jsonl_file
from open_ris_monitor.normalizers.document_types import normalize_document_type
from open_ris_monitor.normalizers.gemeenteoplossingen import normalize_documents
from open_ris_monitor.normalizers.organization import _role_category
from open_ris_monitor.normalizers.relations import (
    normalize_meeting,
    normalize_meeting_document_relation,
    normalize_meeting_item,
    normalize_meeting_item_document_relation,
)
from open_ris_monitor.pipeline import run as pipeline_run
from open_ris_monitor.pipeline.harvest_safety import (
    guard_against_output_shrink,
    protect_public_outputs,
    read_jsonl,
)
from open_ris_monitor.pipeline.relations import fetch_meetings


class FakeWindowedMeetingConnector:
    """Connector stub returning descending meetings across 2027..2023."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self._meetings = [
            {"id": 1, "date": "2027-02-15"},
            {"id": 2, "date": "2026-12-10"},
            {"id": 3, "date": "2026-10-15"},
            {"id": 4, "date": "2025-11-20"},
            {"id": 5, "date": "2025-05-10"},
            {"id": 6, "date": "2024-09-12"},
            {"id": 7, "date": "2023-04-01"},
        ]

    def fetch_meetings_page(
        self,
        *,
        limit: int,
        offset: int,
        date_from: str | None = None,
        date_to: str | None = None,
    ) -> list[dict[str, Any]]:
        self.calls.append(
            {"limit": limit, "offset": offset, "date_from": date_from, "date_to": date_to}
        )
        # Simulate an upstream instance that ignores server-side date filters so client-side
        # windowing and early-stop pagination are exercised end-to-end.
        return self._meetings[offset : offset + limit]

    def fetch_latest_meetings(self, limit: int) -> list[dict[str, Any]]:
        return self._meetings[:limit]

    def fetch_meeting_sessions_page(self, *, limit: int, offset: int) -> list[dict[str, Any]]:
        return []

    def fetch_latest_meeting_sessions(self, limit: int) -> list[dict[str, Any]]:
        return []

    def fetch_meeting(self, meeting_id: int | str) -> dict[str, Any] | None:
        return None

    def fetch_meeting_items(self, meeting_id: int | str) -> list[dict[str, Any]]:
        return []

    def fetch_meeting_documents(self, meeting_id: int | str) -> list[dict[str, Any]]:
        return []

    def fetch_meeting_item_documents(self, meeting_item_id: int | str) -> list[dict[str, Any]]:
        return []


def test_orm06_fetch_meetings_applies_date_window_and_stops_early() -> None:
    connector = FakeWindowedMeetingConnector()
    meetings = fetch_meetings(
        connector,
        scan_limit=100,
        batch_size=2,
        date_from="2025-01-01",
        date_to="2025-12-31",
    )

    assert [m["id"] for m in meetings] == [4, 5]
    # Stopped as soon as a page fell strictly below 2025-01-01 without scanning deeper history
    assert connector.calls[0]["date_from"] == "2025-01-01"
    assert connector.calls[0]["date_to"] == "2025-12-31"
    assert len(connector.calls) == 4


def test_orm06_fetch_meetings_supports_chunk_offset() -> None:
    connector = FakeWindowedMeetingConnector()
    meetings = fetch_meetings(connector, scan_limit=2, batch_size=2, offset=3)
    assert [m["id"] for m in meetings] == [4, 5]


def test_orm07_bounded_retraction_writes_audit_log_and_blocks_large_shrink(
    tmp_path: Path,
) -> None:
    existing = tmp_path / "existing"
    generated = tmp_path / "generated"
    existing.mkdir()
    generated.mkdir()

    base_rows = [{"id": f"huizen-document-{idx}"} for idx in range(1, 51)]
    # Remove 1 document (2% <= 5% and <= max_retracted_identities=2)
    retracted_rows = [row for row in base_rows if row["id"] != "huizen-document-25"]

    (existing / "documents.jsonl").write_text(
        "".join(json.dumps(r) + "\n" for r in base_rows), encoding="utf-8"
    )
    (generated / "documents.jsonl").write_text(
        "".join(json.dumps(r) + "\n" for r in retracted_rows), encoding="utf-8"
    )

    counts = guard_against_output_shrink(
        existing,
        generated,
        max_retracted_identities=2,
    )
    assert counts["documents.jsonl"] == (50, 49)
    audit_rows = read_jsonl(generated / "quality" / "retractions.jsonl")
    assert len(audit_rows) == 1
    assert audit_rows[0]["retracted_identities"] == ["id:huizen-document-25"]

    # Exceeding max_retracted_identities still fails closed
    with pytest.raises(RuntimeError, match="missing identities=1"):
        guard_against_output_shrink(existing, generated, max_retracted_identities=0)


def test_orm07_organization_profile_authoritatively_refreshes_org_files(tmp_path: Path) -> None:
    existing = tmp_path / "existing"
    generated = tmp_path / "generated"
    existing.mkdir()
    generated.mkdir()

    (existing / "documents.jsonl").write_text('{"id":"doc-1"}\n{"id":"doc-2"}\n', encoding="utf-8")
    (existing / "organization_group_memberships.jsonl").write_text(
        '{"id":"m-1"}\n{"id":"m-former-councillor"}\n', encoding="utf-8"
    )
    (generated / "documents.jsonl").write_text('{"id":"doc-2"}\n', encoding="utf-8")
    (generated / "organization_group_memberships.jsonl").write_text(
        '{"id":"m-1"}\n', encoding="utf-8"
    )
    (generated / "latest.json").write_text('{"dataset_documents_total": 1}', encoding="utf-8")

    counts = protect_public_outputs(existing, generated, profile="organization")
    # Documents merged incrementally (2 preserved), memberships refreshed authoritatively (1 kept)
    assert counts["documents.jsonl"] == (2, 2)
    assert counts["organization_group_memberships.jsonl"] == (2, 1)


def test_orm08_confidential_records_are_excluded_across_normalizers() -> None:
    now = datetime(2026, 11, 30, tzinfo=timezone.utc)
    docs = normalize_documents(
        [
            {"id": 1, "title": "Openbaar stuk", "confidential": 0},
            {"id": 2, "title": "Geheim stuk", "confidential": 1},
            {"id": 3, "title": "Besloten stuk", "is_confidential": True},
        ],
        municipality_id="gm0406",
        municipality_slug="huizen",
        source_system_id="go-huizen",
        retrieved_at=now,
    )
    assert [d.source_id for d in docs] == ["1"]

    assert (
        normalize_meeting(
            {"id": 10, "confidential": True, "date": "2026-11-30"},
            municipality_slug="huizen",
            source_system_id="go-huizen",
        )
        is None
    )
    assert (
        normalize_meeting_item(
            {"id": 20, "meeting_id": "10", "confidential": "true", "title": "Besloten"},
            municipality_slug="huizen",
            source_system_id="go-huizen",
        )
        is None
    )
    assert (
        normalize_meeting_document_relation(
            {"meeting_id": "10", "document": {"id": 99, "confidential": True}},
            municipality_slug="huizen",
            source_system_id="go-huizen",
        )
        is None
    )
    assert (
        normalize_meeting_item_document_relation(
            {
                "meeting_id": "10",
                "meeting_item_id": "20",
                "document": {"id": 99, "is_confidential": "1"},
            },
            municipality_slug="huizen",
            source_system_id="go-huizen",
        )
        is None
    )


def test_orm08_run_harvest_upserts_relation_discovered_documents(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    top_doc = {"id": 10, "title": "Top-level document", "confidential": 0}
    item_only_doc = {
        "id": 99,
        "title": "Bijlage alleen onder agendapunt",
        "documentTypeLabel": "Bijlage",
        "confidential": 0,
    }
    confidential_item_doc = {
        "id": 100,
        "title": "Vertrouwelijke bijlage",
        "confidential": 1,
    }

    class FakeHarvestConnector:
        request_delay_seconds = 0.0

        def preflight(self) -> list[dict[str, Any]]:
            return [{"endpoint": "documents", "status": "ok"}]

        def fetch_latest_documents(self, limit: int) -> list[dict[str, Any]]:
            return [top_doc]

        def build_document_download_url(self, doc_id: int | str) -> str:
            return f"https://ris.gemeenteraadhuizen.nl/api/v2/documents/{doc_id}/download"

        def fetch_meetings_page(self, *, limit: int, offset: int, **_: Any) -> list[dict[str, Any]]:
            if offset > 0:
                return []
            return [
                {
                    "id": 500,
                    "date": "2026-11-28",
                    "description": "Raadsvergadering",
                    "url": "/Vergaderingen/Raad/2026/28-november/19:30",
                }
            ]

        def fetch_meeting_documents(self, meeting_id: int | str) -> list[dict[str, Any]]:
            return []

        def fetch_meeting_items(self, meeting_id: int | str) -> list[dict[str, Any]]:
            return [
                {"id": 700, "meeting_id": str(meeting_id), "title": "Bespreekpunt", "sortOrder": 0}
            ]

        def fetch_meeting_item_documents(self, meeting_item_id: int | str) -> list[dict[str, Any]]:
            return [item_only_doc, confidential_item_doc]

    monkeypatch.setattr(
        pipeline_run,
        "load_municipality_config",
        lambda _: {
            "municipality": {"id": "gm0406", "ris_url": "https://ris.gemeenteraadhuizen.nl"},
            "source_system": {
                "id": "huizen-go",
                "base_url": "https://ris.gemeenteraadhuizen.nl/api/v2/",
            },
        },
    )
    monkeypatch.setattr(pipeline_run, "build_connector", lambda _: FakeHarvestConnector())

    public_dir = tmp_path / "public"
    raw_dir = tmp_path / "raw"
    pipeline_run.run_harvest(
        municipality="huizen",
        mode="latest",
        limit=10,
        batch_size=10,
        max_documents=None,
        enrich_checksums=False,
        checksum_max_documents=0,
        include_relations=True,
        meeting_scan_limit=10,
        meeting_item_limit=None,
        raw_dir=raw_dir,
        public_dir=public_dir,
    )

    docs = read_jsonl(public_dir / "documents.jsonl")
    assert {d["id"] for d in docs} == {"huizen-document-10", "huizen-document-99"}
    item_rels = read_jsonl(public_dir / "meeting_item_documents.jsonl")
    assert len(item_rels) == 1
    assert item_rels[0]["document_id"] == "huizen-document-99"
    assert item_rels[0]["source_id"] == "huizen-document-99"
    assert item_rels[0]["target_id"] == "huizen-meeting-item-700"


def test_orm09_canonical_relation_records_match_schemas_and_strict_validator(
    tmp_path: Path,
) -> None:
    meeting = normalize_meeting(
        {
            "id": 1262,
            "date": "2026-12-10",
            "description": "<p>Raadsvergadering 10 december 2026</p>",
            "dmu": {"id": 14, "name": "Raadsvergadering", "sortOrder": 0},
            "url": "/Vergaderingen/Raadsvergadering/2026/10-december/19:30",
        },
        municipality_slug="huizen",
        source_system_id="huizen-go",
        ris_url="https://ris.gemeenteraadhuizen.nl",
    )
    assert meeting is not None
    assert meeting.title == "Raadsvergadering 10 december 2026"
    assert meeting.body_kind == "raad"
    assert (
        meeting.url
        == "https://ris.gemeenteraadhuizen.nl/Vergaderingen/Raadsvergadering/2026/10-december/19:30"
    )
    assert meeting.dmu_sort_order == 0

    item = normalize_meeting_item(
        {"id": 14426, "meeting_id": "1262", "number": "1", "sortOrder": 0, "title": "Opening"},
        municipality_slug="huizen",
        source_system_id="huizen-go",
    )
    assert item is not None
    assert item.sort_order == 0
    assert item.sequence == 0

    rel = normalize_meeting_item_document_relation(
        {"meeting_id": "1262", "meeting_item_id": "14426", "document": {"id": 25927}},
        municipality_slug="huizen",
        source_system_id="huizen-go",
    )
    assert rel is not None
    assert rel.source_id == "huizen-document-25927"
    assert rel.target_id == "huizen-meeting-item-14426"

    for model_obj, schema_name in [
        (meeting.to_dict(), "meeting.schema.json"),
        (item.to_dict(), "agenda_item.schema.json"),
        (rel.to_dict(), "relation.schema.json"),
    ]:
        schema = json.loads(Path("schemas", schema_name).read_text(encoding="utf-8"))
        validate(instance=model_obj, schema=schema)

    invalid_json = tmp_path / "bad.json"
    invalid_json.write_text('{"unexpected": true}', encoding="utf-8")
    assert validate_json_file(invalid_json, Path("schemas/meeting.schema.json")) is False

    valid_jsonl = tmp_path / "meetings.jsonl"
    valid_jsonl.write_text(json.dumps(meeting.to_dict()) + "\n", encoding="utf-8")
    assert validate_jsonl_file(valid_jsonl, Path("schemas/meeting.schema.json")) is True


def test_orm10_role_categories_and_overig_title_fallbacks() -> None:
    assert _role_category("Raadsadviseur") == "griffie"
    assert _role_category("Voorzitter van de gemeenteraad") == "burgemeester"
    assert _role_category("Vicevoorzitter van de gemeenteraad") == "raadslid"
    assert _role_category("Tweede vicevoorzitter van de gemeenteraad") == "raadslid"
    assert _role_category("Voorzitter rekenkamer") == "commissielid"
    assert _role_category("Lid rekenkamer") == "commissielid"
    assert _role_category("Raadslid") == "raadslid"

    assert (
        normalize_document_type("Overig", title="Raadsvoorstel Kadernota 2027").value == "proposal"
    )
    assert (
        normalize_document_type("Overig stuk intern", title="Motie vreemd aan de orde").value
        == "motion"
    )
    assert normalize_document_type("Overig", title="Willekeurig document").value == "other"
    assert normalize_document_type(None, title="Algemeen document").value == "unknown"
