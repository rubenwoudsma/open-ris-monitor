# Open RIS Monitor

[![Validate](https://github.com/rubenwoudsma/open-ris-monitor/actions/workflows/validate.yml/badge.svg)](https://github.com/rubenwoudsma/open-ris-monitor/actions/workflows/validate.yml)
[![Harvest](https://github.com/rubenwoudsma/open-ris-monitor/actions/workflows/harvest.yml/badge.svg)](https://github.com/rubenwoudsma/open-ris-monitor/actions/workflows/harvest.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-blue.svg)](pyproject.toml)

Open RIS Monitor is a small, reproducible open-data pipeline and static TypeScript viewer for public municipal council information from a RIS (*Raadsinformatiesysteem*). It harvests public source metadata, normalizes it into compact schema-validated JSONL and JSON files, builds relational context between documents, meetings, agenda items and council organisation entities, and publishes the result as a static GitHub Pages site.

Reference implementation: **Gemeente Huizen**, using the **GemeenteOplossingen** v2 REST API.

Live viewer:

```text
https://rubenwoudsma.github.io/open-ris-monitor/site/index.html
```

Current release: **v2.1.2**. The project provides progressive browser loading, multi-step dossier lineage across committee and council meetings, explicit provenance-labeled political instrument metadata, council question-to-answer pairing, council organisation context, and automated quality monitoring — while preserving the original static, zero-backend architecture.

## Why this exists

Municipal council information is public, but it is often fragmented across vendor portals, separate meetings, and unindexed PDF attachments. Citizens, journalists, council members, and civic-tech developers can usually download individual PDFs, yet still miss essential context around those files:

- which council, committee, or executive (*College B&W*) meeting a document belongs to;
- how a proposal moved chronologically from college decision to committee debate to final council decision;
- whether a motion or amendment carries an explicit title outcome or a signed *besluitblad*, and whether written council questions have received a written college answer;
- how the council organisation (fractions, committees, active and historical roles) is structured across council terms (*raadsperioden*);
- when the dataset was last refreshed and how complete its relational coverage is per year.

Open RIS Monitor addresses that practical gap by turning public RIS metadata into a predictable, inspectable, and forkable static dataset.

## Architecture at a glance

The project uses a deliberately small static pipeline:

```text
source RIS API
-> preflight & transactional harvest
-> canonical normalization & schema validation
-> relation & attribution indexing
-> JSONL / JSON exports (+ progressive recent/archive shards)
-> static TypeScript viewer
-> GitHub Pages
```

There is no runtime server and no database. The generated files under `data/public/` are the public data contract, and the browser loads them directly (painting immediately from `documents_recent.jsonl` while hydrating `documents_archive.jsonl` in the background).

Key capabilities:

- GemeenteOplossingen v2 REST API connector with preflight checks, retry/backoff, redirect allowlisting, and upstream anomaly guards (including detection of unscoped `/documents/{id}/persons` responses);
- five operational harvest profiles: `quick`, `public`, `relations_window`, `organization`, and `backfill`;
- transactional fail-closed staging, output-shrink guards, retraction tracking, and JSON Schema contract validation;
- canonical document type normalization with title/filename fallbacks (`Raadsvoorstel`, `Raadsbesluit`, `Motie`, `Amendement`, `Schriftelijke vragen`, `Beantwoording vragen`, `Raadsinformatiebrief`, `Collegebesluit`, `Ingekomen stuk`, etc.);
- optional SHA-256 document version tracking without storing PDFs in Git;
- meeting (`Raad`, `Commissie`, `College B&W`) and structured agenda-item relation exports;
- provenance-labeled political attribution (`data/public/quality/political_attribution.json`) for motions, amendments, council questions, and college answer letters;
- public council organisation exports for groups, persons, roles, positions, and group memberships;
- municipality-agnostic viewer branding and council-term filtering driven automatically from `data/public/latest.json`.

## Viewer features

The static viewer (`site/`) provides five main entry points in the top navigation:

### 1. Documents (`Documenten` — default landing view)

The document explorer is the primary entry point:

- **Compact single-row filter bar**: multi-keyword diacritics-insensitive search, normalized document type filter, combined **council-term (`Raadsperiode`) & calendar-year** selector, collapsible `Filters` drawer (governing body / linkage status, fraction mentioned in title, outcome or Q&A status), and removable active filter chips.
- **Dossier & lineage detail (`Documentdetail`)**: opening any document shows a chronological **Behandelroute** timeline across related meetings and agenda items (including subject-stem matching across committee and council sessions), sibling dossier attachments on the same agenda item, and direct links to the official source PDF.
- **Provenance-labeled status & Q&A pairing**: motions and amendments display explicit provenance badges (`Partij vermeld in titel`, `Indiener vermeld in titel`, `Status uit titel`, or `Met besluitblad · uitslag in PDF` when a signed decision sheet is attached without an outcome stamp in the title). Written council questions are automatically paired with written college answer letters (`Beantwoord` / `Open beantwoording →` and reverse `Bijbehorende vragen` links).

### 2. Overview (`Overzicht`)

A scannable three-column civic summary showing:

- upcoming council and committee meetings;
- recent substantive council proposals and college letters;
- recent political instruments (motions, amendments, and council questions) with cleaned titles and status badges.

### 3. Meetings (`Vergaderingen`)

Browse and filter public meetings across governing-body layers (`Raad & commissies` by default, or `Raad`, `Commissie`, `College B&W`, and `Alle lagen`), filterable by council term (`Raadsperiode`), calendar year, committee/organ (`dmu_name`), and past vs. upcoming dates. Meeting detail views render naturally sorted numbered agendas, structural headings, and per-item document lists.

### 4. Organisation (`Organisatie`)

Provides neutral civic context for council fractions, committees, council members, fraction chairs, wethouders, mayor/chair, and griffie roles across active and historical positions. Cross-links jump directly to filtered `Documenten` or `Vergaderingen` views without displaying raw activity counts or political scoreboards.

### 5. Data quality (`Datakwaliteit`)

Transparent health monitor for the published dataset:

- **Freshness banner**: live dataset age status (`Actueel` 0–2 days, `Veroudert` 3–14 days, `Verouderd` >14 days) and last full backfill timestamp.
- **Six CSS-only charts**: yearly relational linkage coverage (%), metadata completeness (%), meetings by governing-body layer, documents by year, normalized document types, and file-size distribution.
- **Inspectable findings & run log**: drill-down tables for unlinked documents (`unlinked_documents.json`), past meetings without linked documents (`meetings_without_documents.json`), and recent pipeline executions (`harvest_runs.jsonl`).

## What it deliberately does not do

Open RIS Monitor is not intended to become:

- a centralized multi-tenant portal or SaaS platform;
- a PDF archive or full-text OCR search engine;
- a push notification service;
- a political ranking or profiling tool.

The repository never commits PDFs to Git. PDF files are only downloaded temporarily when optional SHA-256 checksum enrichment is explicitly requested, and discarded immediately afterward.

## Public data exports

The public dataset is written to `data/public/`:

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

`latest.json` is the operational manifest for the current public dataset. It records `municipality`, `municipality_name`, `municipality_id`, optional `council_terms`, `generated_at`, dataset totals, shard metadata (`documents_archive_hash`), relation and organisation summaries, and output paths. All core JSONL/JSON contracts are validated against `schemas/*.schema.json`.

## Harvest profiles and scheduled cadence

The pipeline supports five profiles (`src/open_ris_monitor/core/config.py`):

- `quick`: fast bounded smoke test (`latest`, 10 documents, up to 50 meetings / 200 agenda items);
- `public` (alias `latest`): regular rolling refresh (`latest`, 250 documents + rolling date-window meeting relations from `-60` to `+60` days, uncapped agenda items);
- `relations_window`: bounded historical relation slice (`--meeting-date-from YYYY-MM-DD --meeting-date-to YYYY-MM-DD`) for fast, chunked multi-year relation backfills;
- `organization`: dedicated refresh of council groups, persons, roles, positions, and memberships without re-crawling all historical meetings;
- `backfill`: full document and relation crawl plus council organisation refresh.

Scheduled GitHub Actions cadence (`.github/workflows/harvest.yml`):

- **Daily (`23 3 * * *`)**: `public` profile;
- **Monthly (`17 4 1 * *`)**: `organization` profile;
- **Monthly (`41 3 1 * *`)**: `backfill` profile.

## Quick start for developers

Requirements:

- Python 3.11 or newer;
- Node.js 20+ (only when modifying TypeScript sources under `site/src/`);
- Git.

Install Python package and dev dependencies:

```bash
python -m pip install --upgrade pip
python -m pip install -e ".[dev]"
```

Run tests, linter, type checks, and export validation:

```bash
ruff check .
mypy src
pytest
python -m open_ris_monitor.exporters.validate_exports
```

Compile the TypeScript frontend bundle (`site/src/` -> `site/assets/build/`):

```bash
npm ci
npx tsc -p tsconfig.json
```

Check upstream RIS API health and run a local smoke harvest:

```bash
python -m open_ris_monitor.diagnostics.gemeenteoplossingen_preflight --municipality huizen
python -m open_ris_monitor.pipeline.run --municipality huizen --profile quick
python -m open_ris_monitor.analysis.generate_public_reports --public-dir data/public
```

Serve the static repository locally to inspect the viewer in a browser:

```bash
python -m http.server 8000
# Open http://localhost:8000/site/index.html
```

## Adopting another municipality (forking guide)

Open RIS Monitor is designed so each municipality runs as its own lightweight fork:

1. **Fork the repository** on GitHub.
2. **Create `config/municipalities/<slug>.yml`** by copying [`config/municipalities/example.yml`](config/municipalities/example.yml) and filling in `municipality.id` (CBS code), `municipality.name`, `municipality.slug`, `ris_url`, and `source_system.base_url`. (Merged municipalities with off-cycle elections can optionally configure `municipality.council_terms`.)
3. **Set the GitHub Actions repository variable `RIS_MUNICIPALITY=<slug>`** (*Settings -> Secrets and variables -> Actions -> Variables*). All scheduled and manual workflows (`harvest.yml`, `discover-ris-api.yml`, `discover-ris-relations.yml`) read `RIS_MUNICIPALITY` automatically — no workflow YAML or frontend HTML edits required.
4. **Adjust cron minutes** in `.github/workflows/harvest.yml` so forks do not hit GemeenteOplossingen at the exact same minute.
5. **Run initial harvests** (`public`, `organization`, and yearly `relations_window` slices or `backfill`), regenerate reports, and enable **GitHub Pages** (*Source: GitHub Actions*). The viewer automatically updates its header, page title, stopwords, fraction patterns, and council terms from `data/public/latest.json`.

For municipalities using a different RIS vendor (such as iBabs or NotuBiz), implement a new connector under `src/open_ris_monitor/connectors/` that maps into the same canonical entities. See:

- [Adding a municipality](docs/adding-a-municipality.md)
- [Connectors](docs/connectors.md)

## Documentation index

- [Architecture](docs/architecture.md) — end-to-end pipeline, progressive static viewer, and design constraints.
- [Data model](docs/data-model.md) — canonical entities, stable identifiers, and relational & organisation schemas.
- [Export contract](docs/export-contract.md) — public `data/public/` JSONL/JSON files, progressive shards, and JSON Schemas.
- [Harvesting](docs/harvesting.md) — harvest profiles, cron schedules, chunked `relations_window` backfills, and fail-closed safety.
- [Quality](docs/quality.md) — freshness, linkage coverage, political attribution provenance, and quality reports.
- [Adding a municipality](docs/adding-a-municipality.md) — step-by-step fork onboarding guide for other municipalities.
- [Connectors](docs/connectors.md) — GemeenteOplossingen v2 connector behavior, API quirks, and adding new vendors.
- [Development](docs/development.md) — local Python & TypeScript workflow, testing, and PR hygiene.
- [Validation and CI](docs/validatie-ci.md) — automated checks in `validate.yml`, `publish.yml`, `harvest.yml`, `sync-issues.yml`, and `release.yml`.
- [Voting and decision outcome research](docs/voting-and-decision-outcome-research.md) — empirical study of GemeenteOplossingen vote and outcome availability.
- [Roadmap](docs/roadmap.md) — completed milestones (`M1`–`M5`, `v2.0.0`–`v2.1.2`) and conservative future scope.
- [July 2026 GemeenteOplossingen API incident](docs/incidents/2026-07-gemeenteoplossingen-api-access.md) — incident analysis and fail-closed recovery design.

## Repository policy

Commit source code, compiled viewer assets (`site/assets/build/`), configuration, JSON Schemas, documentation, and validated public exports (`data/public/`) only.

Do not commit:

- `data/raw/`;
- downloaded PDFs;
- `node_modules/` or `.venv/`;
- temporary caches or ad-hoc scratch diagnostics outside `data/public/quality/`.

## Project status

Open RIS Monitor is in production (**v2.1.2**) for Gemeente Huizen (`17,759` public documents, `745` meetings, `8,187` agenda items, `960` provenance-attributed political instruments, and full council organisation exports) and ready to be forked for other GemeenteOplossingen municipalities.

## License

This project is licensed under the MIT License — see [LICENSE](LICENSE) for the complete license text.
