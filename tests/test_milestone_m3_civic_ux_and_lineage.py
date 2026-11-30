from __future__ import annotations

from datetime import date
from pathlib import Path
import shutil
import subprocess

from open_ris_monitor.analysis.unlinked_documents import analyze_unlinked_documents


def _read(path: str) -> str:
    return Path(path).read_text(encoding="utf-8")


def test_orm11_unlinked_documents_classifies_non_public_college_and_correspondence() -> None:
    docs = [
        {
            "id": "huizen-document-1",
            "source_id": "1",
            "title": "Collegevoorstel vaststellen uitvoeringsregels",
            "document_type": "Collegevoorstel (BBV)",
            "publication_date": "2021-05-12",
        },
        {
            "id": "huizen-document-2",
            "source_id": "2",
            "title": "Brief inwoner inzake verkeersveiligheid",
            "document_type": "Ingekomen stuk",
            "publication_date": "2021-06-01",
        },
        {
            "id": "huizen-document-3",
            "source_id": "3",
            "title": "Motie groenbeheer",
            "document_type": "Motie",
            "publication_date": "2021-06-15",
        },
    ]

    report = analyze_unlinked_documents(docs, [], reference_date=date(2026, 11, 30))
    by_id = {row.document_id: row.suspected_reason for row in report.findings}
    assert (
        by_id["huizen-document-1"] == "public_document_from_non_public_college_or_internal_session"
    )
    assert by_id["huizen-document-2"] == "standalone_registry_or_correspondence_document"
    assert by_id["huizen-document-3"] == "no_exposed_relation_in_current_relation_exports"


def test_orm11_civic_overview_datakwaliteit_and_default_documents_view() -> None:
    index = _read("site/index.html")
    main_ts = _read("site/src/main.ts")
    main_js = _read("site/assets/build/main.js")

    # Documenten remains the default active view on empty hash
    assert 'id="nav-documents" class="top-nav__link top-nav__link--active"' in index
    assert 'id="documents-view" data-view="documents">' in index
    assert 'id="overview-view" data-view="overview" hidden>' in index
    assert 'id="dashboard-view" data-view="dashboard" hidden>' in index

    # Civic Overzicht & Datakwaliteit navigation and Raad/College scope controls exist
    for marker in [
        'id="nav-overview"',
        'href="#overzicht"',
        "Datakwaliteit",
        'href="#datakwaliteit"',
        'id="overview-search-input"',
        'id="overview-scope-select"',
        'id="overview-meetings-list"',
        'id="overview-proposals-list"',
        'id="overview-motions-list"',
        'id="overview-questions-list"',
        'id="meeting-scope-filter"',
        "besloten collegevergaderingen",
    ]:
        assert marker in index, marker

    for content in (main_ts, main_js):
        assert "renderOverview" in content
        assert "matchesMeetingScope" in content
        assert "public_document_from_non_public_college_or_internal_session" in content
        assert "standalone_registry_or_correspondence_document" in content


def test_orm12_tokenized_search_filters_and_shareable_hash_state() -> None:
    index = _read("site/index.html")
    search_ts = _read("site/src/ui/search.ts")
    search_js = _read("site/assets/build/ui/search.js")
    main_ts = _read("site/src/main.ts")
    main_js = _read("site/assets/build/main.js")

    for marker in [
        'id="year-filter"',
        'id="organ-filter"',
        'id="cross-search-results"',
        'id="meeting-year-filter"',
        'id="meeting-dmu-filter"',
    ]:
        assert marker in index, marker

    for content in (search_ts, search_js):
        assert "foldDiacritics" in content
        assert "tokenizeQuery" in content
        assert "matchesSearchTokens" in content
        assert "parseHashRoute" in content
        assert "buildHashRoute" in content
        assert "URLSearchParams" not in content

    for content in (main_ts, main_js):
        assert "populateFilterDropdowns" in content
        assert "documentMatchesOrganFilter" in content
        assert "renderCrossSearchResults" in content
        assert "syncHashQueryState" in content
        assert "URLSearchParams" not in content


def test_orm13_dossier_and_commissie_to_raad_lineage_modules_exist() -> None:
    lineage_ts = _read("site/src/data/lineage.ts")
    lineage_js = _read("site/assets/build/data/lineage.js")
    main_ts = _read("site/src/main.ts")
    main_js = _read("site/assets/build/main.js")
    styles = _read("site/assets/styles.css")

    for content in (lineage_ts, lineage_js):
        assert "compareAgendaItems" in content
        assert "normalizeDossierSubject" in content
        assert "buildSubjectIndex" in content
        assert "buildDocumentLineage" in content
        assert "isAgendaHeading" in content

    for content in (main_ts, main_js):
        assert "Behandelhistorie (Lineage)" in content
        assert "Dossier bij dit agendapunt" in content
        assert "agenda-heading-row" in content

    for marker in [
        ".lineage-timeline",
        ".lineage-step",
        ".dossier-box",
        ".agenda-heading-row",
        ".overview-grid",
    ]:
        assert marker in styles, marker


def test_compiled_search_and_lineage_esm_behavior_with_node_if_available() -> None:
    node_bin = shutil.which("node")
    if not node_bin:
        return

    script = """
import assert from "node:assert/strict";
import { foldDiacritics, tokenizeQuery, matchesSearchTokens, parseHashRoute, buildHashRoute } from "./site/assets/build/ui/search.js";
import { compareAgendaItems, normalizeDossierSubject, buildSubjectIndex, buildDocumentLineage } from "./site/assets/build/data/lineage.js";
import { buildRelationIndexes } from "./site/assets/build/data/relations.js";

assert.equal(foldDiacritics("Reëel & Één   Begroting"), "reeel & een begroting");
const tokens = tokenizeQuery("2026 Één kadernota");
assert.equal(matchesSearchTokens(foldDiacritics("Raadsvoorstel Kadernota Gemeente Huizen 2026 (één geheel)"), tokens), true);
assert.equal(matchesSearchTokens(foldDiacritics("Raadsvoorstel Kadernota Gemeente Huizen 2025"), tokens), false);

assert.deepEqual(parseHashRoute(""), { view: "documents", legacyDocumentId: "", params: {} });
assert.deepEqual(parseHashRoute("#overzicht?q=kadernota%202026&scope=all"), {
  view: "overview",
  legacyDocumentId: "",
  params: { q: "kadernota 2026", scope: "all" },
});
assert.equal(buildHashRoute("documents", {}, "huizen-document-42"), "#documents/huizen-document-42");
assert.equal(buildHashRoute("documents", { year: "2025" }, "huizen-document-42"), "#documents?doc=huizen-document-42&year=2025");

// Agenda natural sorting: sequence wins, then dotted numbers (2 before 10)
const items = [
  { id: "i10", number: "10", title: "Sluiting" },
  { id: "i2", number: "2", title: "Vaststellen agenda" },
  { id: "i2a", number: "2.1", title: "Subpunt" },
];
items.sort(compareAgendaItems);
assert.deepEqual(items.map((x) => x.id), ["i2", "i2a", "i10"]);

// Guardrails: generic headings do NOT produce a subject stem
assert.equal(normalizeDossierSubject("1. Opening"), "");
assert.equal(normalizeDossierSubject("Vaststellen agenda"), "");
const stemA = normalizeDossierSubject("4.2 Bespreekpunt: Raadsvoorstel vaststellen kadernota duurzame mobiliteit");
const stemB = normalizeDossierSubject("9. Raadsvoorstel: Vaststellen kadernota duurzame mobiliteit");
assert.ok(stemA.length >= 18);
assert.equal(stemA, stemB);

// Commissie -> Gemeenteraad lineage reconstruction
const docs = [{ id: "doc-1", source_id: "1", title: "Raadsvoorstel vaststellen kadernota duurzame mobiliteit" }];
const meetings = [
  { id: "m-cie", date: "2026-05-10", title: "Commissie Fysiek Domein", dmu_name: "Commissie Fysiek Domein", body_kind: "commissie" },
  { id: "m-raad", date: "2026-05-28", title: "Raadsvergadering", dmu_name: "Gemeenteraad", body_kind: "raad" },
];
const agendaItems = [
  { id: "ai-cie", meeting_id: "m-cie", number: "4.2", title: "Bespreekpunt: Raadsvoorstel vaststellen kadernota duurzame mobiliteit" },
  { id: "ai-raad", meeting_id: "m-raad", number: "9", title: "Raadsvoorstel: Vaststellen kadernota duurzame mobiliteit" },
];
const indexes = buildRelationIndexes(
  docs,
  meetings,
  agendaItems,
  [],
  [{ meeting_item_id: "ai-cie", document_id: "doc-1" }],
);
const subjectIdx = buildSubjectIndex(agendaItems);
const lineage = buildDocumentLineage(docs[0], indexes, subjectIdx);
assert.equal(lineage.length, 2);
assert.equal(lineage[0].bodyKind, "commissie");
assert.equal(lineage[0].matchKind, "direct");
assert.equal(lineage[1].bodyKind, "raad");
assert.equal(lineage[1].matchKind, "subject");
"""
    completed = subprocess.run(
        [node_bin, "--input-type=module", "-e", script],
        check=False,
        capture_output=True,
        text=True,
    )
    assert completed.returncode == 0, completed.stderr
