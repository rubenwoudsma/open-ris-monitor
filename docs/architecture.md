# Architecture

Open RIS Monitor is a small static open-data pipeline and browser viewer for municipal council information. The core product is not a backend service: it is the reproducible data chain from public RIS source data to schema-validated public files and a static GitHub Pages viewer.

## Pipeline

```text
source RIS API
-> preflight & transactional harvest
-> canonical normalization
-> relation & organisation building
-> quality, attribution & progressive shard generation
-> JSON Schema & integrity validation
-> static TypeScript viewer on GitHub Pages
```

The reference deployment is **Gemeente Huizen** on the **GemeenteOplossingen** v2 API, designed so other municipalities can fork and run their own instance via configuration (`config/municipalities/<slug>.yml` + `vars.RIS_MUNICIPALITY`).

## System layers

```mermaid
flowchart BT
  connector["Connector layer (GemeenteOplossingen v2 API)"] --> normalizer["Normalization layer (vendor payloads to canonical records)"]
  normalizer --> model["Canonical model & relations (documents, meetings, agenda items, organisation)"]
  model --> reports["Analysis & quality layer (dashboard, findings, political attribution, recent/archive shards)"]
  reports --> export["Validation layer (JSON Schemas, referential & shrink/retraction guards)"]
  export --> data["Public data contract (data/public/*.jsonl, latest.json, quality/*.json)"]
  data --> site["Static TypeScript viewer (site/src -> site/assets/build)"]
  site --> pages["GitHub Pages deployment"]
```

## Design constraints

- static site only;
- GitHub Pages deployment;
- no runtime backend;
- no runtime database;
- no PDF storage in Git and no OCR / full-text PDF scraping;
- compact JSONL and JSON exports;
- document-first exploration enriched with meeting, dossier, and council-term context;
- honest provenance labels (never invent unsupported links or vote outcomes);
- municipality-specific, easily forkable deployments;
- fail-closed transactional GitHub Actions workflows.

These constraints are core architectural invariants, not temporary shortcuts.

## Source connector boundary

A connector (`src/open_ris_monitor/connectors/`) talks to a vendor API, validates HTTP/JSON envelopes, handles pagination and retries, and retrieves raw source records. Downstream layers do not depend on vendor HTTP routes.

The proven implementation is `GemeenteOplossingenConnector` (`gemeenteoplossingen.py`). See [connectors.md](connectors.md) for route coverage and upstream anomaly guards.

## Normalization boundary

Normalizers (`src/open_ris_monitor/normalizers/`) map vendor fields (`documentTypeLabel`, `objectId`, `dmu`, `meetingitems`) into stable canonical records (`Document`, `Meeting`, `MeetingItem`, `Relation`, `OrganizationGroup`, `OrganizationPerson`, `OrganizationRole`, `OrganizationPosition`, `OrganizationGroupMembership`).

Document type normalization (`normalizers/document_types.py`) maps vendor labels into canonical types (`proposal`, `decision`, `motion`, `amendment`, `question`, `answer`, `council_memo`, `college_decision`, `incoming_document`, `agenda`, `minutes`, `attachment`, etc.) and applies conservative title/filename fallbacks when a source labels substantive council files as `"Overig"`. Confidential records (`is_confidential=True`) are excluded across all public exports.

## Python dependency boundaries

`open_ris_monitor.models` owns canonical Pydantic data definitions and quality-report models (`models/reports.py`). It depends only on the Python standard library, Pydantic, and sibling model modules — never on connectors, normalizers, pipeline orchestration, exporters, or analysis modules.

Diagnostics (`diagnostics/`) load municipality configuration from `core/municipality_config.py` and instantiate connectors via `connectors/factory.py` without importing `pipeline.run`, ensuring API diagnostics remain usable even if pipeline code is being refactored. Import-boundary tests (`tests/test_import_boundaries.py`) enforce these rules in CI.

JSON Schemas under `schemas/` validate the public export contracts; `exporters/generate_schemas.py` generates the two Pydantic report schemas (`unlinked_documents.schema.json`, `meetings_without_documents.schema.json`) while entity JSONL schemas are maintained explicitly so internal model refactors cannot silently alter the public contract.

## Relation, lineage, and attribution indexing

1. **Relational reconciliation (`pipeline/public_relations.py`)**: builds `meetings.jsonl`, `meeting_items.jsonl`, `meeting_documents.jsonl`, and `meeting_item_documents.jsonl`, reconciling documents discovered exclusively via meeting/agenda endpoints so referential integrity stays intact (`0` orphan relations).
2. **Dossier & lineage (`site/src/data/lineage.ts`)**: groups sibling documents under the same agenda item and links multi-step subject stems across `College -> Commissie -> Raad` meetings into a chronological **Behandelroute** timeline.
3. **Provenance-labeled political attribution (`analysis/political_attribution.py` & `site/src/data/attribution.ts`)**: classifies motions, amendments, council questions, and written college answer letters (`answer`), labels explicit title outcomes/submitters with clear provenance (`Status uit titel`, `Partij vermeld in titel`, `Indiener vermeld in titel`, `Met besluitblad · uitslag in PDF`), and pairs written council questions with college answer letters (`Beantwoord`).

## Public data layer & progressive sharding

All browser-consumed files live under `data/public/`:

```text
data/public/documents.jsonl
data/public/documents_recent.jsonl
data/public/documents_archive.jsonl
data/public/document_versions.jsonl
data/public/harvest_runs.jsonl
data/public/meetings.jsonl
data/public/meeting_items.jsonl
data/public/meeting_documents.jsonl
data/public/meeting_item_documents.jsonl
data/public/organization_groups.jsonl
data/public/organization_persons.jsonl
data/public/organization_roles.jsonl
data/public/organization_positions.jsonl
data/public/organization_group_memberships.jsonl
data/public/latest.json
data/public/quality/summary.json
data/public/quality/dashboard.json
data/public/quality/issues.jsonl
data/public/quality/unlinked_documents.json
data/public/quality/meetings_without_documents.json
data/public/quality/political_attribution.json
data/public/quality/document_types.json
data/public/quality/id_stability.json
data/public/quality/retractions.jsonl
```

To keep initial page loads fast as multi-year archives grow (`17,700+` documents), `generate_public_reports.py` partitions `documents.jsonl` into `documents_recent.jsonl` (recent calendar years) and `documents_archive.jsonl` (historical years, content-addressed via `documents_archive_hash` in `latest.json`).

## Static TypeScript viewer

The viewer lives in `site/` (`site/src/*.ts` compiled via `tsc` into committed ES modules under `site/assets/build/`):

- **Progressive two-stage hydration (`site/src/data/loaders.ts`)**: revalidates `latest.json` first, renders immediately from `documents_recent.jsonl` + relational/organisation files using `?v={harvest_run_id}` cache-busting, and streams `documents_archive.jsonl` (`?v={documents_archive_hash}`) in the background without blocking user interaction.
- **Municipality-agnostic UI**: reads `municipality_name`, `municipality`, and optional `council_terms` from `latest.json` to set branding, stopwords, fraction regexes, and `Raadsperiode` filter options automatically.
- **Five views**: `Documenten` (default landing view), `Overzicht`, `Vergaderingen`, `Organisatie`, and `Datakwaliteit`, all deep-linkable via URL hash state (`#documents?...`, `#meetings?...`, etc.).

## GitHub Actions workflows

- `.github/workflows/validate.yml`: runs Ruff, Mypy, Pytest, JSON Schema generation check, TypeScript build-drift check (`npx tsc -p tsconfig.json`), and `validate_exports` on pushes and PRs.
- `.github/workflows/harvest.yml`: runs scheduled (`public`, `organization`, `backfill`) and manual harvests into transactional staging (`data/.harvest-staging`), validates safety/shrink guards, and commits `data/public/` on success.
- `.github/workflows/publish.yml`: builds and deploys the static viewer and `data/public/` to GitHub Pages.
- `.github/workflows/sync-issues.yml`: idempotently syncs `docs/backlog/roadmap_issues.yml` to GitHub Milestones, Labels, and Issues.
- `.github/workflows/release.yml`: publishes GitHub Releases from version tags (`v*.*.*`) and `docs/releases/vX.Y.Z.md`.

## Related documentation

- [data-model.md](data-model.md)
- [export-contract.md](export-contract.md)
- [harvesting.md](harvesting.md)
- [connectors.md](connectors.md)
- [quality.md](quality.md)
