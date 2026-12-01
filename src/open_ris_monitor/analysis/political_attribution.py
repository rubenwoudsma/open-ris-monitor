"""Conservative political instrument attribution and recent/archive shard helpers.

GemeenteOplossingen API v2 `/documents/{id}/persons` returns HTTP 200 with the
unscoped global `/persons` directory (`totalCount: 99`) for every document rather
than document authors. Attribution therefore extracts only explicit outcome badges
and fractie/member mentions from official RIS titles and filenames, recording
`provenance = "title_match"` on every derived field.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone
import hashlib
from pathlib import Path
import re
from typing import Any, Iterable
import unicodedata


OUTCOME_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("aangenomen", re.compile(r"\baangenomen\b", re.IGNORECASE)),
    ("verworpen", re.compile(r"\bverworpen\b", re.IGNORECASE)),
    ("ingetrokken", re.compile(r"\bingetrokken\b", re.IGNORECASE)),
    ("aangehouden", re.compile(r"\baangehouden\b", re.IGNORECASE)),
)

MOTION_TITLE_START_RE = re.compile(
    r"^(?:[a-z]?\d+[\.\s-]+)?(?:(?:\(aangepast\)\s*)?(?:getekend\s+)?besluitblad(?:\s+(?:nr\.?|en|\+|-))?(?:\s+[\d\.a-z]+)?\s*(?:[-+]\s*)?)?"
    r"(?:(?:aangenomen|verworpen|ingetrokken|aangehouden)\s*[-:]?\s*)?motie\b",
    re.IGNORECASE,
)
AMENDMENT_TITLE_START_RE = re.compile(
    r"^(?:[a-z]?\d+[\.\s-]+)?(?:(?:\(aangepast\)\s*)?(?:getekend\s+)?besluitblad(?:\s+(?:nr\.?|en|\+|-))?(?:\s+[\d\.a-z]+)?\s*(?:[-+]\s*)?)?"
    r"(?:(?:aangenomen|verworpen|ingetrokken|aangehouden)\s*[-:]?\s*)?amendement(?:svoorstel)?\b",
    re.IGNORECASE,
)
ANSWER_TITLE_START_RE = re.compile(
    r"^(?:[a-z]?\d+[\.\s-]+)?(?:(?:getekend\s+)?besluitblad(?:\s+nr\.?)?(?:\s+[\d\.a-z]+)?\s*(?:[-+]\s*)?)?"
    r"(?:brief\s+|collegebrief\s+|memo\s+|raadsinformatiebrief\s+)?"
    r"(?:beantwoording|beantwoordingsbrief|antwoord(?:en|brief|nota)?|memorie van antwoord|nadere beantwoording)\b",
    re.IGNORECASE,
)


def _fold_text(value: str) -> str:
    nfd = unicodedata.normalize("NFD", value)
    stripped = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    # Normalize spaced hyphens ("Vos - Breel" -> "vos-breel")
    collapsed_hyphens = re.sub(r"\s*-\s*", "-", stripped.lower())
    return re.sub(r"\s+", " ", collapsed_hyphens).strip()


def classify_political_instrument(record: dict[str, Any]) -> str | None:
    """Return 'motion', 'amendment', 'question', 'answer', or None."""
    norm_type = (
        str(record.get("normalized_document_type") or record.get("type") or "").strip().lower()
    )
    source_type = str(record.get("document_type") or "").strip().lower()
    title = str(record.get("title") or "").replace("\xa0", " ").strip()
    filename = str(record.get("filename") or "").replace("\xa0", " ").strip()
    folded_title = _fold_text(title)

    # Incoming letters from external municipalities/citizens are not local council instruments
    if norm_type == "incoming_document" or source_type == "ingekomen stuk":
        return None
    if "prive persoon" in folded_title or "privepersoon" in folded_title:
        return None

    if norm_type == "motion" or "motie" in source_type or MOTION_TITLE_START_RE.search(title):
        return "motion"
    if (
        norm_type == "amendment"
        or "amendement" in source_type
        or AMENDMENT_TITLE_START_RE.search(title)
    ):
        return "amendment"
    if (
        norm_type == "answer"
        or "beantwoording" in source_type
        or (
            (ANSWER_TITLE_START_RE.search(title) or ANSWER_TITLE_START_RE.search(filename))
            and (
                "vragen" in folded_title
                or norm_type in {"question", "answer", "decision", "other", ""}
            )
        )
    ):
        return "answer"
    if norm_type == "question" or "vragen" in source_type:
        return "question"
    if re.search(r"\b(?:raads|commissie)vragen\b", folded_title):
        return "question"
    return None


def build_fractie_patterns(
    fractie: dict[str, Any],
    *,
    municipality_slug: str = "huizen",
) -> list[re.Pattern[str]]:
    """Build conservative word-bounded regexes for a Fractie and its standard RIS acronyms."""
    name = str(fractie.get("name") or "").strip()
    if not name:
        return []

    muni = str(fractie.get("municipality_slug") or municipality_slug or "").strip().lower()
    phrases_ci: set[str] = {name}
    acronyms_cs: set[str] = set()
    acronyms_ci: set[str] = set()

    # Joined/split spelling variants used by municipal clerks
    if "gemeente belangen" in name.lower():
        phrases_ci.add(re.sub(r"(?i)gemeente\s+belangen", "Gemeentebelangen", name))
        acronyms_ci.add("GBH")
    if "dorpsbelangen" in name.lower():
        phrases_ci.add("Dorpsbelangen")
        acronyms_ci.add("DBH")

    # Split single-word CamelCase names >= 8 chars ("GroenLinks" -> "Groen Links" + "GL")
    if len(name) >= 8 and " " not in name and not name.isupper():
        split_camel = re.sub(r"([a-z])([A-Z])", r"\1 \2", name)
        if split_camel != name:
            phrases_ci.add(split_camel)
        caps = "".join(ch for ch in name if ch.isupper())
        if 2 <= len(caps) <= 5:
            acronyms_cs.add(caps)

    # Short uppercase party names ("PRO", "CDA", "SGP", "VVD", "D66")
    if len(name) <= 4 and any(ch.isupper() for ch in name) and name.upper() == name:
        if muni:
            phrases_ci.add(f"{name} {muni.capitalize()}")
        if name == "PRO" or len(name) <= 2:
            acronyms_cs.add(name)
            phrases_ci.discard(name)
        else:
            acronyms_ci.add(name)
            phrases_ci.discard(name)

    words = [w for w in re.split(r"\s+", name) if w]
    if len(words) >= 2:
        if (
            muni
            and words[-1].lower() == muni
            and len(words) == 2
            and words[0].isupper()
            and len(words[0]) >= 2
        ):
            if words[0] == "PRO" or len(words[0]) <= 2:
                acronyms_cs.add(words[0])
            else:
                acronyms_ci.add(words[0])
        else:
            acro_mixed = "".join(
                (w[0].lower() if w.lower() in {"voor", "van"} else w[0].upper()) for w in words
            )
            acro_upper = acro_mixed.upper()
            if len(acro_upper) == 2 and acro_upper not in {"TH", "DH", "PH"}:
                acronyms_cs.add(acro_upper)
            elif len(acro_upper) >= 3:
                acronyms_ci.add(acro_mixed)
                acronyms_ci.add(acro_upper)

    patterns: list[re.Pattern[str]] = []
    for phrase in sorted(phrases_ci, key=len, reverse=True):
        patterns.append(
            re.compile(rf"(?<![A-Za-z0-9]){re.escape(phrase)}(?![A-Za-z0-9])", re.IGNORECASE)
        )
    for acro in sorted(acronyms_ci, key=len, reverse=True):
        patterns.append(
            re.compile(rf"(?<![A-Za-z0-9]){re.escape(acro)}(?![A-Za-z0-9])", re.IGNORECASE)
        )
    for acro in sorted(acronyms_cs, key=len, reverse=True):
        patterns.append(re.compile(rf"(?<![A-Za-z0-9]){re.escape(acro)}(?![A-Za-z0-9])"))
    return patterns


def _person_surname_folded(person: dict[str, Any]) -> str:
    last_name = str(person.get("last_name") or "").strip().rstrip(".")
    preposition = str(person.get("preposition") or "").strip()
    combined = f"{preposition} {last_name}".strip() if preposition else last_name
    return _fold_text(combined)


def _person_first_initial(person: dict[str, Any]) -> str:
    first = _fold_text(str(person.get("first_name") or "").strip().strip("."))
    return first[0] if first else ""


def _person_display_name(person: dict[str, Any]) -> str:
    display = str(person.get("display_name") or "").strip().rstrip(".")
    if display and display != ". .":
        return display
    parts = [
        str(person.get("first_name") or "").strip(),
        str(person.get("preposition") or "").strip(),
        str(person.get("last_name") or "").strip().rstrip("."),
    ]
    return " ".join(p for p in parts if p and p != ".")


def analyze_political_attribution(
    documents: Iterable[dict[str, Any]],
    organization_groups: Iterable[dict[str, Any]],
    organization_persons: Iterable[dict[str, Any]],
    organization_group_memberships: Iterable[dict[str, Any]],
) -> dict[str, Any]:
    """Extract conservative outcome, fractie, and person mentions on political instruments."""
    groups_list = list(organization_groups)
    fracties = [g for g in groups_list if str(g.get("type") or "").strip().lower() == "fractie"]
    fractie_ids = {str(g.get("id") or "") for g in fracties if g.get("id")}
    compiled_fracties = [(g, build_fractie_patterns(g)) for g in fracties]

    person_fractie_ids: dict[str, set[str]] = {}
    for mem in organization_group_memberships:
        gid = str(mem.get("group_id") or "")
        pid = str(mem.get("person_id") or "")
        if gid in fractie_ids and pid:
            person_fractie_ids.setdefault(pid, set()).add(gid)

    # Deduplicate person records that appear twice with same display name (preferring lowest id / active)
    unique_persons_by_key: dict[tuple[str, str], dict[str, Any]] = {}
    for person in organization_persons:
        disp = _person_display_name(person)
        surname = _person_surname_folded(person)
        if len(surname) < 3 or "(go)" in disp.lower() or not disp:
            continue
        key = (_fold_text(disp), surname)
        existing = unique_persons_by_key.get(key)
        pid = str(person.get("id") or "")
        if existing is None:
            unique_persons_by_key[key] = person
        else:
            # Merge fractie memberships across duplicate person rows
            prev_pid = str(existing.get("id") or "")
            merged_gids = person_fractie_ids.get(prev_pid, set()) | person_fractie_ids.get(
                pid, set()
            )
            if prev_pid:
                person_fractie_ids[prev_pid] = merged_gids

    valid_persons = list(unique_persons_by_key.values())
    persons_by_surname: dict[str, list[dict[str, Any]]] = {}
    for person in valid_persons:
        persons_by_surname.setdefault(_person_surname_folded(person), []).append(person)

    by_kind: Counter[str] = Counter()
    by_outcome: Counter[str] = Counter()
    by_fractie: Counter[str] = Counter()
    with_party_count = 0
    with_person_count = 0
    instruments_total = 0
    attributions: list[dict[str, Any]] = []

    for doc in documents:
        kind = classify_political_instrument(doc)
        if kind is None:
            continue
        instruments_total += 1
        by_kind[kind] += 1

        title = str(doc.get("title") or "")
        filename = str(doc.get("filename") or "")
        combined_text = f"{title} {filename}".strip()
        folded_title = _fold_text(combined_text)

        outcome: str | None = None
        if kind in {"motion", "amendment"}:
            for code, pattern in OUTCOME_PATTERNS:
                if pattern.search(combined_text):
                    outcome = code
                    by_outcome[code] += 1
                    break

        matched_groups: list[dict[str, Any]] = []
        matched_group_id_set: set[str] = set()
        for fractie, patterns in compiled_fracties:
            if any(pat.search(combined_text) for pat in patterns):
                gid = str(fractie.get("id") or "")
                if gid and gid not in matched_group_id_set:
                    matched_group_id_set.add(gid)
                    matched_groups.append(fractie)
                    by_fractie[str(fractie.get("name") or gid)] += 1

        matched_persons: list[dict[str, Any]] = []
        matched_person_ids: set[str] = set()

        # 1. Exact full display name match (e.g. "Marian van den Berge")
        for person in valid_persons:
            pid = str(person.get("id") or "")
            disp_folded = _fold_text(_person_display_name(person))
            if len(disp_folded) >= 6 and re.search(
                rf"(?<![a-z0-9\-]){re.escape(disp_folded)}(?![a-z0-9\-])",
                folded_title,
            ):
                if pid and pid not in matched_person_ids:
                    matched_person_ids.add(pid)
                    matched_persons.append(person)

        # 2. Initial + surname match or courtesy-prefix + surname match
        for surname, candidates in persons_by_surname.items():
            # Skip if surname only appears right after 'wethouder(s)' without a question/motion submitter prefix
            if re.search(
                rf"\bwethouders?\s+[^,;()]*?(?<![a-z0-9\-]){re.escape(surname)}(?![a-z0-9\-])",
                folded_title,
            ):
                if not re.search(
                    rf"\b(?:vragen|motie|amendement)\s+(?:van\s+)?(?:de\s+heer|mevrouw|raadslid)\s+(?:[a-z]\.\s*)*{re.escape(surname)}(?![a-z0-9\-])",
                    folded_title,
                ):
                    continue

            # Check initial + surname: e.g. "M. Vos-Breel", "de heer R. Rebel"
            init_match = re.search(
                rf"(?<![a-z0-9])([a-z])\.(?:[a-z]\.)*\s*{re.escape(surname)}(?![a-z0-9\-])",
                folded_title,
            )
            if init_match:
                initial = init_match.group(1)
                init_candidates = [p for p in candidates if _person_first_initial(p) == initial]
                if len(init_candidates) > 1 and matched_group_id_set:
                    init_candidates = [
                        p
                        for p in init_candidates
                        if person_fractie_ids.get(str(p.get("id") or ""), set())
                        & matched_group_id_set
                    ]
                if len(init_candidates) == 1:
                    pid = str(init_candidates[0].get("id") or "")
                    if pid and pid not in matched_person_ids:
                        matched_person_ids.add(pid)
                        matched_persons.append(init_candidates[0])
                continue

            # Bare surname with courtesy prefix ("mevrouw Terlouw", "de heer Ormel")
            bare_match = re.search(
                rf"\b(?:heer|mevrouw|mw\.?|dhr\.?|raadslid|fractievoorzitter)\s+{re.escape(surname)}(?![a-z0-9\-])",
                folded_title,
            )
            if bare_match:
                narrowed = candidates
                if len(narrowed) > 1 and matched_group_id_set:
                    narrowed = [
                        p
                        for p in narrowed
                        if person_fractie_ids.get(str(p.get("id") or ""), set())
                        & matched_group_id_set
                    ]
                if len(narrowed) == 1:
                    pid = str(narrowed[0].get("id") or "")
                    if pid and pid not in matched_person_ids:
                        matched_person_ids.add(pid)
                        matched_persons.append(narrowed[0])

        if matched_groups:
            with_party_count += 1
        if matched_persons:
            with_person_count += 1

        if outcome or matched_groups or matched_persons:
            doc_id = str(doc.get("id") or "")
            if doc_id:
                attributions.append(
                    {
                        "document_id": doc_id,
                        "instrument_kind": kind,
                        "outcome": outcome,
                        "outcome_provenance": "title_match" if outcome else None,
                        "group_ids": [str(g["id"]) for g in matched_groups],
                        "group_names": [str(g.get("name") or g["id"]) for g in matched_groups],
                        "person_ids": [str(p["id"]) for p in matched_persons],
                        "person_names": [_person_display_name(p) for p in matched_persons],
                        "actor_provenance": "title_match"
                        if (matched_groups or matched_persons)
                        else None,
                    }
                )

    attributions.sort(key=lambda item: item["document_id"])
    return {
        "schema_version": "1.0.0",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "source_endpoint_note": (
            "GemeenteOplossingen API v2 /documents/{id}/persons returns the unscoped global "
            "/persons directory rather than document authors; attribution uses conservative "
            "official title/filename metadata matching only."
        ),
        "instruments_total": instruments_total,
        "attributed_instruments_count": len(attributions),
        "summary": {
            "by_instrument_kind": dict(sorted(by_kind.items())),
            "by_outcome": dict(sorted(by_outcome.items())),
            "by_fractie": dict(sorted(by_fractie.items())),
            "with_party_count": with_party_count,
            "with_person_count": with_person_count,
        },
        "attributions": attributions,
    }


def partition_documents_by_recency(
    documents: Iterable[dict[str, Any]],
    *,
    recent_cutoff_year: int | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], int]:
    """Split public documents into (recent_docs, archive_docs, cutoff_year).

    Documents with a 4-digit year >= cutoff_year (or missing date metadata) stay in
    `recent_docs` for fast initial viewer paint; older historical documents go to
    `archive_docs` for non-blocking background hydration.
    """
    docs_list = list(documents)
    if recent_cutoff_year is None:
        years: list[int] = []
        for doc in docs_list:
            raw_date = str(doc.get("date") or doc.get("publication_date") or "").strip()
            if len(raw_date) >= 4 and raw_date[:4].isdigit():
                year_val = int(raw_date[:4])
                if 1990 <= year_val <= 2100:
                    years.append(year_val)
        anchor_year = max(years) if years else datetime.now(timezone.utc).year
        # Cap anchor_year at current UTC year if future placeholder dates exist
        current_utc_year = datetime.now(timezone.utc).year
        effective_anchor = min(anchor_year, current_utc_year)
        recent_cutoff_year = effective_anchor - 1

    recent_docs: list[dict[str, Any]] = []
    archive_docs: list[dict[str, Any]] = []
    for doc in docs_list:
        raw_date = str(doc.get("date") or doc.get("publication_date") or "").strip()
        if len(raw_date) >= 4 and raw_date[:4].isdigit():
            if int(raw_date[:4]) < recent_cutoff_year:
                archive_docs.append(doc)
                continue
        recent_docs.append(doc)
    return recent_docs, archive_docs, recent_cutoff_year


def file_sha256_short(path: Path, length: int = 12) -> str | None:
    """Return a short deterministic hex SHA-256 digest for static cache-busting."""
    if not path.exists() or path.stat().st_size == 0:
        return None
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    return digest[:length]
