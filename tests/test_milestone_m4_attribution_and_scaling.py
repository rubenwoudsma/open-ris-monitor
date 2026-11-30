from __future__ import annotations

from pathlib import Path
import shutil
import subprocess

from open_ris_monitor.analysis.gemeenteoplossingen_discovery import (
    detect_unscoped_person_subcollection,
)
from open_ris_monitor.analysis.political_attribution import (
    analyze_political_attribution,
    partition_documents_by_recency,
)


def _read(path: str) -> str:
    return Path(path).read_text(encoding="utf-8")


def test_orm14_detects_unscoped_document_persons_leak() -> None:
    leaked_samples = [
        {"document_id": "27421", "total_count": 99, "person_ids": ["128", "129", "130"]},
        {"document_id": "27714", "total_count": 99, "person_ids": ["128", "129", "130"]},
        {"document_id": "8865", "total_count": 99, "person_ids": ["128", "129", "130"]},
    ]
    verdict = detect_unscoped_person_subcollection(leaked_samples, global_person_count=99)
    assert verdict["is_unscoped_global_leak"] is True
    assert verdict["uniform_total_count"] == 99

    scoped_samples = [
        {"document_id": "1", "total_count": 1, "person_ids": ["44"]},
        {"document_id": "2", "total_count": 2, "person_ids": ["50", "96"]},
    ]
    clean_verdict = detect_unscoped_person_subcollection(scoped_samples, global_person_count=99)
    assert clean_verdict["is_unscoped_global_leak"] is False


def test_orm14_political_attribution_disambiguates_parties_persons_and_outcomes() -> None:
    groups = [
        {"id": "huizen-group-2", "name": "CDA", "type": "Fractie", "municipality_slug": "huizen"},
        {
            "id": "huizen-group-4",
            "name": "GroenLinks",
            "type": "Fractie",
            "municipality_slug": "huizen",
        },
        {
            "id": "huizen-group-16",
            "name": "ChristenUnie",
            "type": "Fractie",
            "municipality_slug": "huizen",
        },
        {
            "id": "huizen-group-165",
            "name": "Gemeente Belangen Huizen",
            "type": "Fractie",
            "municipality_slug": "huizen",
        },
        {"id": "huizen-group-166", "name": "PRO", "type": "Fractie", "municipality_slug": "huizen"},
        {
            "id": "huizen-group-167",
            "name": "Forum voor Democratie",
            "type": "Fractie",
            "municipality_slug": "huizen",
        },
    ]
    persons = [
        {
            "id": "p-yvonne",
            "first_name": "Yvonne",
            "last_name": "Vos",
            "display_name": "Yvonne Vos",
        },
        {
            "id": "p-marianne",
            "first_name": "Marianne",
            "last_name": "Vos - Breel",
            "display_name": "Marianne Vos - Breel",
        },
        {
            "id": "p-alex",
            "first_name": "Alex",
            "last_name": "Honing",
            "display_name": "Alex Honing",
        },
        {
            "id": "p-niek",
            "first_name": "Niek",
            "last_name": "Honing",
            "display_name": "Niek Honing",
        },
        {
            "id": "p-rutger",
            "first_name": "Rutger",
            "last_name": "Rebel",
            "display_name": "Rutger Rebel",
        },
        {
            "id": "p-terlouw",
            "first_name": "Marijke",
            "last_name": "Terlouw",
            "display_name": "Marijke Terlouw",
        },
    ]
    memberships = [
        {"group_id": "huizen-group-2", "person_id": "p-marianne"},
        {"group_id": "huizen-group-16", "person_id": "p-terlouw"},
    ]
    documents = [
        {
            "id": "doc-m1",
            "normalized_document_type": "motion",
            "document_type": "Moties",
            "title": "Besluitblad + Motie M2 28102026 FvD Standaardisering Begrotingsdocumenten AANGENOMEN",
        },
        {
            "id": "doc-a1",
            "normalized_document_type": "amendment",
            "document_type": "Amendementen",
            "title": "Besluitblad + Amendement A1 28102026 CU Programmabegroting VERWORPEN",
        },
        {
            "id": "doc-q1",
            "normalized_document_type": "question",
            "document_type": "Vragen van raadsleden",
            "title": "Commissievragen van mevrouw M. Vos-Breel (CDA) en Groen Links over verkeer",
        },
        {
            "id": "doc-q2",
            "normalized_document_type": "question",
            "document_type": "Vragen van raadsleden",
            "title": "Beantwoording vragen mevrouw Terlouw over mededeling wethouders Van der Kleij en Rebel",
        },
        {
            "id": "doc-q3",
            "normalized_document_type": "question",
            "document_type": "Vragen van raadsleden",
            "title": "Raadsvragen van de heer Honing (PRO Huizen) over parkeren",
        },
    ]

    report = analyze_political_attribution(documents, groups, persons, memberships)
    by_doc = {row["document_id"]: row for row in report["attributions"]}

    assert by_doc["doc-m1"]["outcome"] == "aangenomen"
    assert by_doc["doc-m1"]["outcome_provenance"] == "title_match"
    assert by_doc["doc-m1"]["group_names"] == ["Forum voor Democratie"]

    assert by_doc["doc-a1"]["outcome"] == "verworpen"
    assert by_doc["doc-a1"]["group_names"] == ["ChristenUnie"]

    # Hyphenated surname + initial matches Marianne Vos - Breel, NOT Yvonne Vos
    assert by_doc["doc-q1"]["person_ids"] == ["p-marianne"]
    assert set(by_doc["doc-q1"]["group_names"]) == {"CDA", "GroenLinks"}

    # Wethouder Rebel is NOT falsely attributed as submitter; Terlouw IS matched
    assert by_doc["doc-q2"]["person_ids"] == ["p-terlouw"]

    # Ambiguous bare surname 'Honing' (Alex vs Niek) is NOT guessed, while PRO Huizen IS matched
    assert by_doc["doc-q3"]["person_ids"] == []
    assert by_doc["doc-q3"]["group_names"] == ["PRO"]


def test_orm15_recent_vs_archive_partitioning_and_cache_strategy() -> None:
    docs = [
        {"id": "d-2026", "date": "2026-05-01", "title": "Recent"},
        {"id": "d-2025", "date": "2025-02-10", "title": "Recent prev year"},
        {"id": "d-2024", "date": "2024-12-31", "title": "Archive"},
        {"id": "d-nodate", "date": None, "title": "No date stays in recent"},
    ]
    recent, archive, cutoff = partition_documents_by_recency(docs, recent_cutoff_year=2025)
    assert cutoff == 2025
    assert [d["id"] for d in recent] == ["d-2026", "d-2025", "d-nodate"]
    assert [d["id"] for d in archive] == ["d-2024"]

    # Verify zero cache: "no-store" across viewer fetch modules
    for path in (
        "site/src/data/jsonl.ts",
        "site/src/data/loaders.ts",
        "site/src/main.ts",
        "site/assets/build/data/jsonl.js",
        "site/assets/build/data/loaders.js",
        "site/assets/build/main.js",
    ):
        content = _read(path)
        assert "no-store" not in content, f"Unexpected no-store in {path}"

    loaders_ts = _read("site/src/data/loaders.ts")
    loaders_js = _read("site/assets/build/data/loaders.js")
    for content in (loaders_ts, loaders_js):
        assert '"no-cache"' in content
        assert "withVersionParam" in content
        assert "loadPublicDataProgressively" in content
        assert "documents_archive_hash" in content


def test_orm14_viewer_filters_provenance_badges_and_organisatie_crosslinks() -> None:
    index = _read("site/index.html")
    main_ts = _read("site/src/main.ts")
    main_js = _read("site/assets/build/main.js")
    attr_ts = _read("site/src/data/attribution.ts")
    attr_js = _read("site/assets/build/data/attribution.js")

    for marker in ['id="party-filter"', 'id="outcome-filter"']:
        assert marker in index

    for content in (attr_ts, attr_js):
        assert "Status uit titel" in content
        assert "Partij vermeld in titel" in content
        assert "Indiener vermeld in titel" in content
        assert "buildAttributionIndex" in content

    for content in (main_ts, main_js):
        assert "createAttributionBadges" in content
        assert "Bekijk fractie" in content
        assert "moties/vragen" in content
        assert "vermelde vragen/moties" in content
        assert "hydrateViewerFromDataset" in content


def test_compiled_attribution_and_versioned_urls_in_node_if_available() -> None:
    node_bin = shutil.which("node")
    if not node_bin:
        return

    script = """
import assert from "node:assert/strict";
import { withVersionParam } from "./site/assets/build/data/jsonl.js";
import { buildAttributionIndex } from "./site/assets/build/data/attribution.js";

assert.equal(withVersionParam("../data/public/documents_recent.jsonl", "run-123"), "../data/public/documents_recent.jsonl?v=run-123");
assert.equal(withVersionParam("../data/public/documents.jsonl", ""), "../data/public/documents.jsonl");

const groups = [
  { id: "g-cda", name: "CDA", type: "Fractie" },
  { id: "g-fvd", name: "Forum voor Democratie", type: "Fractie" },
  { id: "g-cie", name: "Commissie Fysiek Domein", type: "Commissie" },
  { id: "g-raad", name: "Gemeenteraad", type: "Bestuur & Organisatie" },
];
const persons = [
  { id: "p-1", first_name: "Marianne", last_name: "Vos - Breel", display_name: "Marianne Vos - Breel" },
  { id: "p-2", first_name: "Yvonne", last_name: "Vos", display_name: "Yvonne Vos" },
];
const memberships = [{ group_id: "g-cda", person_id: "p-1" }];
const meetings = [
  { id: "m1", dmu_name: "Commissie Fysiek Domein" },
  { id: "m2", dmu_name: "Raadsvergadering" },
];
const docs = [
  { id: "d1", normalized_document_type: "motion", title: "Motie M2 FvD Standaardisering AANGENOMEN" },
  { id: "d2", normalized_document_type: "question", title: "Vragen mevrouw M. Vos-Breel (CDA) over verkeer" },
];

const idx = buildAttributionIndex(docs, groups, persons, memberships, meetings, null, "huizen");
assert.equal(idx.byDocumentId.get("d1")?.outcome, "aangenomen");
assert.deepEqual(idx.byDocumentId.get("d1")?.group_ids, ["g-fvd"]);
assert.deepEqual(idx.byDocumentId.get("d2")?.person_ids, ["p-1"]);
assert.equal(idx.dmuNameByGroupId.get("g-cie"), "Commissie Fysiek Domein");
assert.equal(idx.dmuNameByGroupId.get("g-raad"), "Raadsvergadering");
"""
    completed = subprocess.run(
        [node_bin, "--input-type=module", "-e", script],
        check=False,
        capture_output=True,
        text=True,
    )
    assert completed.returncode == 0, completed.stderr
