"""Raw relational harvest helpers for meeting and agenda-item context."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import inspect
import threading
from typing import Any, Literal, Protocol

import requests

RelationScanMode = Literal["full", "latest"]


class RelationConnector(Protocol):
    """Connector methods needed by the raw relation harvest."""

    def fetch_meetings_page(self, *, limit: int, offset: int) -> list[dict[str, Any]]: ...

    def fetch_latest_meetings(self, limit: int) -> list[dict[str, Any]]: ...

    def fetch_meeting_sessions_page(self, *, limit: int, offset: int) -> list[dict[str, Any]]: ...

    def fetch_latest_meeting_sessions(self, limit: int) -> list[dict[str, Any]]: ...

    def fetch_meeting(self, meeting_id: int | str) -> dict[str, Any] | None: ...

    def fetch_meeting_items(self, meeting_id: int | str) -> list[dict[str, Any]]: ...

    def fetch_meeting_documents(self, meeting_id: int | str) -> list[dict[str, Any]]: ...

    def fetch_meeting_item_documents(self, meeting_item_id: int | str) -> list[dict[str, Any]]: ...


def _as_source_id(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _short_error(exc: BaseException) -> dict[str, str]:
    return {
        "type": type(exc).__name__,
        "message": str(exc)[:500],
    }


def _is_relation_fetch_error(exc: BaseException) -> bool:
    """Return whether a relation endpoint error should not fail the whole harvest."""
    return isinstance(exc, requests.RequestException | ValueError)


def extract_meeting_id_from_session(session: dict[str, Any]) -> str | None:
    """Extract the linked meeting ID from a legacy meetingsession record."""
    container = session.get("container")
    if isinstance(container, dict):
        meeting = container.get("meeting")
        if isinstance(meeting, dict):
            meeting_id = _as_source_id(meeting.get("id"))
            if meeting_id is not None:
                return meeting_id

    meeting = session.get("meeting")
    if isinstance(meeting, dict):
        return _as_source_id(meeting.get("id"))

    return None


def stable_unique(values: list[str]) -> list[str]:
    """Return unique values while preserving first-seen order."""
    seen: set[str] = set()
    result: list[str] = []
    for value in values:
        if value in seen:
            continue
        seen.add(value)
        result.append(value)
    return result


def _supports_documented_meeting_scan(
    connector: RelationConnector,
    *,
    scan_mode: RelationScanMode,
) -> bool:
    """Return whether the connector can scan the documented /meetings endpoint.

    Older tests and third-party connector fakes may only implement the legacy
    meetingsession methods. Keep that fallback available while making the real
    GemeenteOplossingen connector use /meetings.
    """
    if scan_mode == "latest":
        return hasattr(connector, "fetch_latest_meetings")
    return hasattr(connector, "fetch_meetings_page")


def _meeting_iso_date(meeting: dict[str, Any]) -> str | None:
    raw_date = meeting.get("date")
    if not isinstance(raw_date, str):
        return None
    cleaned = raw_date.strip()[:10]
    if len(cleaned) == 10 and cleaned[4] == "-" and cleaned[7] == "-":
        return cleaned
    return None


def _meeting_in_date_window(
    meeting: dict[str, Any],
    *,
    date_from: str | None,
    date_to: str | None,
) -> bool:
    if date_from is None and date_to is None:
        return True
    meeting_date = _meeting_iso_date(meeting)
    if meeting_date is None:
        return False
    if date_from is not None and meeting_date < date_from:
        return False
    if date_to is not None and meeting_date > date_to:
        return False
    return True


def _supports_meeting_date_params(connector: RelationConnector) -> bool:
    method = getattr(connector, "fetch_meetings_page", None)
    if method is None:
        return False
    try:
        params = inspect.signature(method).parameters
    except (TypeError, ValueError):
        return False
    return "date_from" in params and "date_to" in params


def fetch_meetings(
    connector: RelationConnector,
    *,
    scan_limit: int,
    batch_size: int = 100,
    scan_mode: RelationScanMode = "full",
    offset: int = 0,
    date_from: str | None = None,
    date_to: str | None = None,
) -> list[dict[str, Any]]:
    """Fetch a bounded number of meetings from the documented /meetings endpoint.

    This helper intentionally falls back to the legacy meetingsession traversal
    when a connector fake or older adapter does not yet expose /meetings scan
    methods. The production GemeenteOplossingen connector added for #69 does
    implement these methods, so real harvests prefer the documented endpoint.
    """
    if scan_limit <= 0:
        raise ValueError("scan_limit must be greater than 0")
    if batch_size <= 0:
        raise ValueError("batch_size must be greater than 0")
    if offset < 0:
        raise ValueError("offset must be 0 or greater")
    if scan_mode not in {"full", "latest"}:
        raise ValueError("scan_mode must be 'full' or 'latest'")

    if not _supports_documented_meeting_scan(connector, scan_mode=scan_mode):
        return []

    if scan_mode == "latest" and offset == 0 and date_from is None and date_to is None:
        return connector.fetch_latest_meetings(scan_limit)

    pass_dates = (date_from is not None or date_to is not None) and _supports_meeting_date_params(
        connector
    )
    meetings: list[dict[str, Any]] = []
    current_offset = offset
    seen_newer_than_floor = False

    while len(meetings) < scan_limit:
        limit = (
            batch_size
            if (date_from is not None or date_to is not None)
            else min(batch_size, scan_limit - len(meetings))
        )
        if pass_dates:
            page = connector.fetch_meetings_page(  # type: ignore[call-arg]
                limit=limit,
                offset=current_offset,
                date_from=date_from,
                date_to=date_to,
            )
        else:
            page = connector.fetch_meetings_page(limit=limit, offset=current_offset)
        if not page:
            break

        for meeting in page:
            if _meeting_in_date_window(meeting, date_from=date_from, date_to=date_to):
                meetings.append(meeting)
                if len(meetings) >= scan_limit:
                    break

        current_offset += len(page)
        if len(page) < limit:
            break

        if date_from is not None:
            page_dates = [d for m in page if (d := _meeting_iso_date(m)) is not None]
            if any(d >= date_from for d in page_dates):
                seen_newer_than_floor = True
            if (
                page_dates
                and all(d < date_from for d in page_dates)
                and (seen_newer_than_floor or page_dates[0] >= page_dates[-1])
            ):
                break

    return meetings


def fetch_meeting_sessions(
    connector: RelationConnector,
    *,
    scan_limit: int,
    batch_size: int = 100,
    scan_mode: RelationScanMode = "full",
) -> list[dict[str, Any]]:
    """Fetch legacy meetingsession records.

    This helper is retained for backwards compatibility, but #69 relation harvests
    use the documented /meetings traversal instead of /meetingsessions.
    """
    if scan_limit <= 0:
        raise ValueError("scan_limit must be greater than 0")
    if batch_size <= 0:
        raise ValueError("batch_size must be greater than 0")
    if scan_mode not in {"full", "latest"}:
        raise ValueError("scan_mode must be 'full' or 'latest'")

    if scan_mode == "latest":
        return connector.fetch_latest_meeting_sessions(scan_limit)

    sessions: list[dict[str, Any]] = []
    offset = 0
    while len(sessions) < scan_limit:
        limit = min(batch_size, scan_limit - len(sessions))
        page = connector.fetch_meeting_sessions_page(limit=limit, offset=offset)
        if not page:
            break
        sessions.extend(page)
        offset += len(page)
        if len(page) < limit:
            break
    return sessions


def _collect_single_meeting_relations(
    worker_connector: RelationConnector,
    meeting_id: str,
    *,
    item_limit: int | None = None,
) -> tuple[
    list[dict[str, Any]],
    list[dict[str, Any]],
    list[dict[str, Any]],
    list[dict[str, Any]],
]:
    """Fetch meeting documents, agenda items, and agenda-item documents for one meeting."""
    errors: list[dict[str, Any]] = []
    m_docs: list[dict[str, Any]] = []
    m_items: list[dict[str, Any]] = []
    mi_docs: list[dict[str, Any]] = []

    try:
        documents_for_meeting = worker_connector.fetch_meeting_documents(meeting_id)
    except Exception as exc:
        if not _is_relation_fetch_error(exc):
            raise
        errors.append(
            {"scope": "meeting_documents", "meeting_id": meeting_id, "error": _short_error(exc)}
        )
        documents_for_meeting = []

    for document in documents_for_meeting:
        m_docs.append({"meeting_id": meeting_id, "document": document})

    if item_limit is not None and item_limit <= 0:
        return m_docs, m_items, mi_docs, errors

    try:
        items_for_meeting = worker_connector.fetch_meeting_items(meeting_id)
    except Exception as exc:
        if not _is_relation_fetch_error(exc):
            raise
        errors.append(
            {"scope": "meeting_items", "meeting_id": meeting_id, "error": _short_error(exc)}
        )
        return m_docs, m_items, mi_docs, errors

    if item_limit is not None:
        items_for_meeting = items_for_meeting[:item_limit]

    for item in items_for_meeting:
        item_with_context = dict(item)
        item_with_context.setdefault("meeting_id", meeting_id)
        m_items.append(item_with_context)

        meeting_item_id = _as_source_id(item.get("id"))
        if meeting_item_id is None:
            continue

        try:
            documents_for_item = worker_connector.fetch_meeting_item_documents(meeting_item_id)
        except Exception as exc:
            if not _is_relation_fetch_error(exc):
                raise
            errors.append(
                {
                    "scope": "meeting_item_documents",
                    "meeting_id": meeting_id,
                    "meeting_item_id": meeting_item_id,
                    "error": _short_error(exc),
                }
            )
            continue

        for document in documents_for_item:
            mi_docs.append(
                {
                    "meeting_id": meeting_id,
                    "meeting_item_id": meeting_item_id,
                    "document": document,
                }
            )

    return m_docs, m_items, mi_docs, errors


def collect_raw_relation_harvest(
    connector: RelationConnector,
    *,
    meeting_scan_limit: int,
    meeting_session_batch_size: int = 100,
    meeting_item_limit: int | None = None,
    meeting_session_scan_mode: RelationScanMode = "full",
    meeting_scan_offset: int = 0,
    meeting_date_from: str | None = None,
    meeting_date_to: str | None = None,
    relation_max_workers: int = 1,
) -> dict[str, Any]:
    """Collect raw meetings, meeting items and document relation records.

    The relation scan uses the documented GemeenteOplossingen API traversal:
    /meetings, /meetings/{id}/meetingitems, /meetings/{id}/documents, and
    /meetingitems/{id}/documents. The legacy /meetingsessions endpoint is not
    used for the primary relation harvest because it is undocumented and can fail
    for deeper offsets.
    """
    if meeting_item_limit is not None and meeting_item_limit <= 0:
        raise ValueError("meeting_item_limit must be greater than 0 when provided")

    relation_errors: list[dict[str, Any]] = []
    skipped_meeting_ids: list[str] = []
    meeting_scan_source = "meetings"

    if _supports_documented_meeting_scan(connector, scan_mode=meeting_session_scan_mode):
        meeting_sessions: list[dict[str, Any]] = []
        meetings = fetch_meetings(
            connector,
            scan_limit=meeting_scan_limit,
            batch_size=meeting_session_batch_size,
            scan_mode=meeting_session_scan_mode,
            offset=meeting_scan_offset,
            date_from=meeting_date_from,
            date_to=meeting_date_to,
        )
        candidate_meeting_ids = stable_unique(
            [
                meeting_id
                for meeting in meetings
                if (meeting_id := _as_source_id(meeting.get("id"))) is not None
            ]
        )
        meeting_ids_to_scan = candidate_meeting_ids
    else:
        meeting_scan_source = "meetingsessions"
        meeting_sessions = fetch_meeting_sessions(
            connector,
            scan_limit=meeting_scan_limit,
            batch_size=meeting_session_batch_size,
            scan_mode=meeting_session_scan_mode,
        )
        candidate_meeting_ids = stable_unique(
            [
                meeting_id
                for session in meeting_sessions
                if (meeting_id := extract_meeting_id_from_session(session)) is not None
            ]
        )
        meetings = []
        meeting_ids_to_scan = []
        for meeting_id in candidate_meeting_ids:
            try:
                meeting = connector.fetch_meeting(meeting_id)
            except Exception as exc:
                if not _is_relation_fetch_error(exc):
                    raise
                skipped_meeting_ids.append(meeting_id)
                relation_errors.append(
                    {
                        "scope": "meeting",
                        "meeting_id": meeting_id,
                        "error": _short_error(exc),
                    }
                )
                continue
            if meeting is None:
                skipped_meeting_ids.append(meeting_id)
                continue
            meetings.append(meeting)
            resolved_meeting_id = _as_source_id(meeting.get("id")) or meeting_id
            meeting_ids_to_scan.append(resolved_meeting_id)

    meeting_items: list[dict[str, Any]] = []
    meeting_documents: list[dict[str, Any]] = []
    meeting_item_documents: list[dict[str, Any]] = []
    effective_workers = (
        max(1, int(relation_max_workers))
        if meeting_item_limit is None and getattr(connector, "request_delay_seconds", 0.0) == 0.0
        else 1
    )

    if effective_workers > 1 and len(meeting_ids_to_scan) > 1:
        thread_local = threading.local()

        def _worker_for_thread() -> RelationConnector:
            worker = getattr(thread_local, "connector", None)
            if worker is None:
                clone_fn = getattr(connector, "clone_for_worker", None)
                worker = clone_fn() if callable(clone_fn) else connector
                thread_local.connector = worker
            return worker

        def _task(
            mid: str,
        ) -> tuple[
            list[dict[str, Any]],
            list[dict[str, Any]],
            list[dict[str, Any]],
            list[dict[str, Any]],
        ]:
            return _collect_single_meeting_relations(_worker_for_thread(), mid)

        with ThreadPoolExecutor(max_workers=effective_workers) as pool:
            for m_docs, m_items, mi_docs, errs in pool.map(_task, meeting_ids_to_scan):
                meeting_documents.extend(m_docs)
                meeting_items.extend(m_items)
                meeting_item_documents.extend(mi_docs)
                relation_errors.extend(errs)
    else:
        item_budget_remaining = meeting_item_limit
        for meeting_id in meeting_ids_to_scan:
            m_docs, m_items, mi_docs, errs = _collect_single_meeting_relations(
                connector,
                meeting_id,
                item_limit=item_budget_remaining,
            )
            meeting_documents.extend(m_docs)
            meeting_items.extend(m_items)
            meeting_item_documents.extend(mi_docs)
            relation_errors.extend(errs)
            if item_budget_remaining is not None:
                item_budget_remaining -= len(m_items)

    summary: dict[str, Any] = {
        "meeting_session_scan_mode": meeting_session_scan_mode,
        "meeting_sessions_seen": len(meeting_sessions),
        "candidate_meetings_seen": len(candidate_meeting_ids),
        "meetings_seen": len(meetings),
        "meetings_skipped": len(skipped_meeting_ids),
        "relation_errors_seen": len(relation_errors),
        "meeting_items_seen": len(meeting_items),
        "meeting_document_relations_seen": len(meeting_documents),
        "meeting_item_document_relations_seen": len(meeting_item_documents),
    }
    if meeting_scan_offset:
        summary["meeting_scan_offset"] = meeting_scan_offset
    if meeting_date_from is not None:
        summary["meeting_date_from"] = meeting_date_from
    if meeting_date_to is not None:
        summary["meeting_date_to"] = meeting_date_to

    return {
        "meeting_sessions": meeting_sessions,
        "candidate_meeting_ids": candidate_meeting_ids,
        "skipped_meeting_ids": skipped_meeting_ids,
        "relation_errors": relation_errors,
        "meetings": meetings,
        "meeting_items": meeting_items,
        "meeting_documents": meeting_documents,
        "meeting_item_documents": meeting_item_documents,
        "meeting_scan_source": meeting_scan_source,
        "summary": summary,
    }
