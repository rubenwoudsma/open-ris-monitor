from __future__ import annotations

from collections import Counter
from datetime import date, datetime, timezone
from typing import Any, Iterable

from open_ris_monitor.analysis.dashboard import (
    _clean_identifier_groups,
    _has_typed_identifier_overlap,
    _relation_document_identifier_groups,
)
from open_ris_monitor.models.reports import (
    UnlinkedDocumentFinding,
    UnlinkedDocumentsReport,
)


def _field(record: Any, name: str) -> Any:
    if isinstance(record, dict):
        return record.get(name)
    return getattr(record, name, None)


def _as_text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _parse_date(value: Any) -> date | None:
    text = _as_text(value)
    if not text:
        return None
    normalized = text.replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(normalized).date()
    except ValueError:
        pass
    try:
        return date.fromisoformat(text[:10])
    except ValueError:
        return None


def _first_date(record: Any, field_names: Iterable[str]) -> date | None:
    for name in field_names:
        parsed = _parse_date(_field(record, name))
        if parsed is not None:
            return parsed
    raw = _field(record, "raw")
    if isinstance(raw, dict):
        for name in field_names:
            parsed = _parse_date(raw.get(name))
            if parsed is not None:
                return parsed
    return None


def _date_bucket(reference: date, meeting_date: date | None, publication_date: date | None) -> str:
    candidate = meeting_date or publication_date
    if candidate is None:
        return "unknown_date"
    delta = (candidate - reference).days
    if delta < -30:
        return "historical"
    if delta < -7:
        return "recent_past"
    if delta <= 7:
        return "near_current"
    return "future"


def _suspected_reason(
    bucket: str,
    has_meeting_date: bool,
    document_type: str | None = None,
) -> str:
    if bucket in {"near_current", "future"} and has_meeting_date:
        return "near_current_or_future_meeting_relations_may_not_be_final_upstream"
    if bucket == "unknown_date":
        return "missing_date_metadata_prevents_relation_window_classification"
    lowered_type = (document_type or "").strip().lower()
    if lowered_type:
        if (
            "college" in lowered_type
            or "burgemeestervoorstel" in lowered_type
            or "b&w" in lowered_type
            or "(intern)" in lowered_type
        ):
            return "public_document_from_non_public_college_or_internal_session"
        if (
            "ingekomen stuk" in lowered_type
            or "mededeling" in lowered_type
            or "kennisgeving" in lowered_type
            or "ter kennisname" in lowered_type
            or "aanvullende gegevens" in lowered_type
            or "bezwaar" in lowered_type
            or "klacht" in lowered_type
            or "zienswijze" in lowered_type
        ):
            return "standalone_registry_or_correspondence_document"
    return "no_exposed_relation_in_current_relation_exports"


def classify_unlinked_documents(
    documents: Iterable[dict[str, Any]],
    relation_groups: Iterable[Iterable[Any]],
    *,
    reference_date: date | None = None,
) -> list[UnlinkedDocumentFinding]:
    """Classify documents not represented in current relation exports.

    This diagnostic intentionally does not create links. It compares canonical and
    source document identifiers against existing meeting-level and agenda-item-level
    relation exports, then groups the remaining documents into stable date buckets.
    """
    relation_id_groups: dict[str, set[str]] = {
        "id": set(),
        "source_id": set(),
        "object_id": set(),
        "url": set(),
    }
    for relations in relation_groups:
        for relation in relations:
            for key, values in _clean_identifier_groups(
                _relation_document_identifier_groups(relation)
            ).items():
                relation_id_groups.setdefault(key, set()).update(values)

    reference = reference_date or datetime.now(timezone.utc).date()
    findings: list[UnlinkedDocumentFinding] = []
    for document in documents:
        if _has_typed_identifier_overlap(document, relation_id_groups):
            continue
        publication = _first_date(
            document,
            ("publication_datetime", "publication_date", "publicationDate", "published_at", "date"),
        )
        meeting = _first_date(document, ("meeting_date", "meetingDate", "date"))
        bucket = _date_bucket(reference, meeting, publication)
        doc_type = _as_text(_field(document, "document_type")) or _as_text(
            _field(document, "documentTypeLabel")
        )
        findings.append(
            UnlinkedDocumentFinding(
                document_id=_as_text(_field(document, "id")),
                source_id=_as_text(_field(document, "source_id")),
                title=_as_text(_field(document, "title"))
                or _as_text(_field(document, "description")),
                document_type=doc_type,
                publication_date=publication.isoformat() if publication is not None else None,
                meeting_date=meeting.isoformat() if meeting is not None else None,
                date_bucket=bucket,
                suspected_reason=_suspected_reason(bucket, meeting is not None, doc_type),
            )
        )
    return findings


def summarize_unlinked_documents(
    findings: Iterable[UnlinkedDocumentFinding],
) -> dict[str, dict[str, int]]:
    """Summarize unlinked diagnostics by date bucket, reason and document type."""
    buckets: Counter[str] = Counter()
    reasons: Counter[str] = Counter()
    document_types: Counter[str] = Counter()
    for finding in findings:
        buckets[finding.date_bucket] += 1
        reasons[finding.suspected_reason] += 1
        document_types[finding.document_type or "unknown"] += 1
    return {
        "by_date_bucket": dict(sorted(buckets.items())),
        "by_suspected_reason": dict(sorted(reasons.items())),
        "by_document_type": dict(sorted(document_types.items())),
    }


def analyze_unlinked_documents(
    documents: list[dict[str, Any]],
    relation_groups: Iterable[Iterable[Any]],
    *,
    reference_date: date | None = None,
    max_findings: int | None = None,
) -> UnlinkedDocumentsReport:
    """Generate a report of documents without any meeting relations."""
    findings = classify_unlinked_documents(
        documents, relation_groups, reference_date=reference_date
    )
    findings.sort(
        key=lambda f: (f.meeting_date or f.publication_date or "", f.document_id or ""),
        reverse=True,
    )
    summary = summarize_unlinked_documents(findings)
    exported_findings = findings[:max_findings] if max_findings is not None else findings

    return UnlinkedDocumentsReport(
        generated_at=datetime.now(timezone.utc),
        documents_total=len(documents),
        unlinked_documents_count=len(findings),
        summary=summary,
        findings=exported_findings,
    )
