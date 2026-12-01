from __future__ import annotations

import json
from pathlib import Path
import shutil
import subprocess

import pytest


def _read(path: str) -> str:
    return Path(path).read_text(encoding="utf-8")


def test_orm16_compact_single_row_filter_toolbars_and_hidden_filename_column() -> None:
    index = _read("site/index.html")
    styles = _read("site/assets/styles.css")
    main_ts = _read("site/src/main.ts")
    main_js = _read("site/assets/build/main.js")

    # Documenten remains the default active landing view
    assert 'id="nav-documents" class="top-nav__link top-nav__link--active"' in index
    assert 'id="documents-view" data-view="documents">' in index

    for marker in [
        'class="toolbar__row"',
        'id="toggle-document-filters"',
        'id="document-filters-drawer"',
        'id="active-document-filters"',
        'id="toggle-meeting-filters"',
        'id="meeting-filters-drawer"',
        'id="active-meeting-filters"',
        'class="table-toolbar-meta"',
        '<th scope="col" hidden>Bestand</th>',
    ]:
        assert marker in index, marker

    for css_marker in [
        ".toolbar__row",
        ".toolbar__drawer",
        ".filter-chip",
        ".table-toolbar-meta",
    ]:
        assert css_marker in styles, css_marker

    for content in (main_ts, main_js):
        assert "showFilenameColumn: false" in content
        assert "renderActiveDocumentFilterChips" in content
        assert "renderActiveMeetingFilterChips" in content


def test_orm17_scannable_overview_layout_and_streamlined_rows() -> None:
    index = _read("site/index.html")
    styles = _read("site/assets/styles.css")
    main_ts = _read("site/src/main.ts")
    main_js = _read("site/assets/build/main.js")

    for marker in [
        'class="overview-meetings-strip"',
        'class="overview-grid overview-grid--three"',
        'id="overview-more-meetings"',
        'id="overview-more-proposals"',
        'id="overview-more-motions"',
        'id="overview-more-questions"',
    ]:
        assert marker in index, marker

    for css_marker in [
        ".overview-meetings-strip",
        ".overview-meeting-card",
        ".overview-grid--three",
        ".compact-stream-list",
        ".compact-stream-row",
    ]:
        assert css_marker in styles, css_marker

    for content in (main_ts, main_js):
        assert "createCompactStreamList" in content
        assert "formatOverviewTitle" in content


def test_orm18_raadsperiode_filter_uncounted_person_links_and_context_note() -> None:
    search_ts = _read("site/src/ui/search.ts")
    search_js = _read("site/assets/build/ui/search.js")
    main_ts = _read("site/src/main.ts")
    main_js = _read("site/assets/build/main.js")

    for content in (search_ts, search_js):
        assert "term:2026-2030" in content
        assert "term:2022-2026" in content
        assert "term:2018-2022" in content
        assert "matchesPeriodOrYear" in content

    for content in (main_ts, main_js):
        assert "Bekijk vermelde vragen/moties →" in content
        assert "${personDocCount} vermelde vragen/moties" not in content
        assert "coalitie of oppositie" in content
        assert "Raadsperiode" in content


def test_orm19_datakwaliteit_v21_dimensions_and_harvest_runs_table() -> None:
    index = _read("site/index.html")
    main_ts = _read("site/src/main.ts")
    main_js = _read("site/assets/build/main.js")

    assert 'id="harvest-runs-title"' in index
    assert 'id="harvest-runs-body"' in index

    styles = _read("site/assets/styles.css")
    assert "grid-template-columns: minmax(0, 1fr);" in styles
    assert "min-width: 0;" in styles

    for content in (main_ts, main_js):
        assert "Koppelingsdekking per jaar (%)" in content
        assert "Metadata-volledigheid (%)" in content
        assert "Vergaderingen per bestuurslaag" in content
        assert "${DATA_BASE}/harvest_runs.jsonl" in content
        assert "Trend documenten per jaar" not in content


def test_v211_qa_pairing_besluitblad_indicator_and_answer_classification() -> None:
    from open_ris_monitor.analysis.political_attribution import classify_political_instrument

    # Misfiled motion under 'Vragen van raadsleden' is recognized as motion
    assert (
        classify_political_instrument(
            {
                "document_type": "Vragen van raadsleden",
                "normalized_document_type": "question",
                "title": "Besluitblad + VERWORPEN motie M4 - Integrale verkeersveiligheid",
            }
        )
        == "motion"
    )
    # College answer under 'Besluit' or 'Vragen van raadsleden' is recognized as answer
    assert (
        classify_political_instrument(
            {
                "document_type": "Besluit",
                "normalized_document_type": "decision",
                "title": "Besluitblad 5.8 Beantwoording door het college van de raadsvragen de heer Ormel (VVD) over Uitspraak AP",
            }
        )
        == "answer"
    )
    # Citizen B-list letter is excluded from council instruments
    assert (
        classify_political_instrument(
            {
                "document_type": "Overig",
                "normalized_document_type": "answer",
                "title": "Beantwoordingsbrief B4 Kwetsbaarheid OV (Privé persoon) geanonimiseerd",
            }
        )
        is None
    )

    node_bin = shutil.which("node")
    if not node_bin:
        return

    script = """
import assert from "node:assert/strict";
import { buildAttributionIndex } from "./site/assets/build/data/attribution.js";

const groups = [{ id: "g-vvd", name: "VVD", type: "Fractie" }];
const persons = [{ id: "p-ormel", first_name: "J.", last_name: "Ormel", display_name: "J. Ormel" }];
const memberships = [{ group_id: "g-vvd", person_id: "p-ormel" }];
const docs = [
  {
    id: "m-voted",
    document_type: "Moties",
    normalized_document_type: "motion",
    title: "Besluitblad en Motie M1 5-11-2026 VVD Transparante beoordeling opvanglocaties",
  },
  {
    id: "q-1",
    publication_date: "2026-02-10",
    document_type: "Vragen van raadsleden",
    normalized_document_type: "question",
    title: "Raadsvragen de heer Ormel (VVD) over Uitspraak Autoriteit Persoonsgegevens",
  },
  {
    id: "a-1",
    publication_date: "2026-02-12",
    document_type: "Vragen van raadsleden",
    normalized_document_type: "question",
    title: "Beantwoording raadsvragen de heer Ormel (VVD) over Uitspraak Autoriteit Persoonsgegevens",
  },
];

const idx = buildAttributionIndex(docs, groups, persons, memberships, [], null, "huizen");
assert.equal(idx.hasBesluitbladByDocumentId.has("m-voted"), true);
assert.equal(idx.questionStatusByDocumentId.get("q-1"), "answered");
assert.equal(idx.questionStatusByDocumentId.get("a-1"), "answer_doc");
assert.equal(idx.answeredByDocumentId.get("q-1"), "a-1");
assert.deepEqual(idx.questionIdsByAnswerId.get("a-1"), ["q-1"]);
"""
    completed = subprocess.run(
        [node_bin, "--input-type=module", "-e", script],
        check=False,
        capture_output=True,
        text=True,
    )
    assert completed.returncode == 0, completed.stderr


def test_compiled_m5_period_matching_and_overview_titles_in_node_if_available() -> None:
    node_bin = shutil.which("node")
    if not node_bin:
        return

    script = """
import assert from "node:assert/strict";
import {
  COUNCIL_TERMS,
  formatOverviewTitle,
  matchesPeriodOrYear,
  periodOrYearLabel,
} from "./site/assets/build/ui/search.js";

assert.equal(COUNCIL_TERMS.length, 3);
assert.equal(periodOrYearLabel("term:2022-2026"), "Raadsperiode 2022–2026");
assert.equal(periodOrYearLabel("2025"), "Jaar: 2025");

// Exact municipal council term cutoffs for Huizen
assert.equal(matchesPeriodOrYear("2022-03-29", "term:2018-2022"), true);
assert.equal(matchesPeriodOrYear("2022-03-29", "term:2022-2026"), false);
assert.equal(matchesPeriodOrYear("2022-03-30", "term:2022-2026"), true);
assert.equal(matchesPeriodOrYear("2026-03-31T19:30:00", "term:2022-2026"), true);
assert.equal(matchesPeriodOrYear("2026-04-01", "term:2022-2026"), false);
assert.equal(matchesPeriodOrYear("2026-04-01", "term:2026-2030"), true);
assert.equal(matchesPeriodOrYear("2025-11-14", "2025"), true);
assert.equal(matchesPeriodOrYear("2025-11-14", "2026"), false);

// Overview title prefix condensation
assert.equal(
  formatOverviewTitle("Besluitblad + Motie M2 28102026 FvD Standaardisering Begrotingsdocumenten AANGENOMEN"),
  "Motie M2 · FvD Standaardisering Begrotingsdocumenten",
);
assert.equal(
  formatOverviewTitle("Beantwoording door het college van schriftelijke vragen van de fractie VVD over verkeersveiligheid"),
  "Beantwoording: verkeersveiligheid",
);
assert.equal(
  formatOverviewTitle("Schriftelijke raadsvragen van mevrouw M. Vos-Breel over woningbouw Havenstraat"),
  "Vragen: woningbouw Havenstraat",
);
"""
    completed = subprocess.run(
        [node_bin, "--input-type=module", "-e", script],
        check=False,
        capture_output=True,
        text=True,
    )
    assert completed.returncode == 0, completed.stderr


def test_fork_portability_example_config_and_workflows(monkeypatch: pytest.MonkeyPatch) -> None:
    from open_ris_monitor.core.municipality_config import load_municipality_config
    from open_ris_monitor.pipeline.run import parse_args

    example_cfg = load_municipality_config("example")
    assert example_cfg["municipality"]["id"] == "gm0000"
    assert example_cfg["municipality"]["name"] == "Example Municipality"
    assert example_cfg["municipality"]["slug"] == "example"
    assert example_cfg["source_system"]["id"] == "example-gemeenteoplossingen"
    assert example_cfg["source_system"]["connector"] == "gemeenteoplossingen"
    assert example_cfg["harvest"]["extract_text"] is False
    assert example_cfg["storage"]["commit_pdf_files"] is False

    monkeypatch.setenv("RIS_MUNICIPALITY", "example")
    parsed = parse_args([])
    assert parsed.municipality == "example"

    latest = json.loads(Path("data/public/latest.json").read_text(encoding="utf-8"))
    assert latest["municipality"] == "huizen"
    assert latest["municipality_name"] == "Huizen"

    for wf_path in [
        Path(".github/workflows/harvest.yml"),
        Path(".github/workflows/discover-ris-api.yml"),
        Path(".github/workflows/discover-ris-relations.yml"),
    ]:
        wf_text = wf_path.read_text(encoding="utf-8")
        assert "vars.RIS_MUNICIPALITY" in wf_text

    readme_text = Path("README.md").read_text(encoding="utf-8")
    assert "MVP 1.1" not in readme_text
    assert "v2.1.2" in readme_text


def test_compiled_fork_portability_council_terms_and_stopwords_in_node_if_available() -> None:
    node_bin = shutil.which("node")
    if not node_bin:
        return

    script = """
import assert from "node:assert/strict";
import {
  matchesPeriodOrYear,
  periodOrYearLabel,
  resolveCouncilTerms,
} from "./site/assets/build/ui/search.js";
import { buildSubjectIndex } from "./site/assets/build/data/lineage.js";

const customTerms = resolveCouncilTerms([
  {
    value: "2023-2026",
    label: "Raadsperiode 2023–2026 (herindeling)",
    start_date: "2023-01-02",
    end_date: "2026-03-31",
  },
]);
assert.equal(customTerms.length, 1);
assert.equal(customTerms[0].value, "term:2023-2026");
assert.equal(periodOrYearLabel("term:2023-2026", customTerms), "Raadsperiode 2023–2026 (herindeling)");
assert.equal(matchesPeriodOrYear("2023-02-15", "term:2023-2026", customTerms), true);
assert.equal(matchesPeriodOrYear("2022-11-15", "term:2023-2026", customTerms), false);

// Fallback when council_terms is omitted or empty
assert.equal(resolveCouncilTerms(undefined).length, 3);
assert.equal(resolveCouncilTerms([]).length, 3);

// Dynamic municipality stopwords prevent grouping unrelated items on municipality name alone
const items = [
  { id: "i-1", title: "Voorstel inzake gemeente Gooise Meren" },
  { id: "i-2", title: "Besluit inzake gemeente Gooise Meren" },
];
const idx = buildSubjectIndex(items, "Gooise Meren");
assert.equal(idx.subjectByAgendaItemId.has("i-1"), false);
"""
    completed = subprocess.run(
        [node_bin, "--input-type=module", "-e", script],
        check=False,
        capture_output=True,
        text=True,
    )
    assert completed.returncode == 0, completed.stderr
