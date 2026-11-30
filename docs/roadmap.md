# Roadmap

Open RIS Monitor evolves conservatively around one non-negotiable architectural principle: **a forkable, zero-backend, zero-database static data pipeline and viewer published on GitHub Pages**.

## Architectural Guardrails

All future milestones preserve these constraints:

- static site only (no runtime server, no database);
- compact, schema-validated JSONL and JSON public contracts under `data/public/`;
- no PDF storage in Git and no OCR / PDF text-extraction dependencies;
- fail-closed transactional staging (`data/.harvest-staging`) before promotion;
- honest provenance: never invent unsupported relations or political voting behavior;
- municipality-specific, easily forkable GitHub Actions deployments.

## Key Baseline Insight: Relation Coverage (November 2026)

Analysis of the Huizen public dataset (`17,655` documents across `2018–2026`) proved that the overall `12.65%` meeting-relation coverage is caused by **harvest windowing**, not missing links in the GemeenteOplossingen API:

- **2026 (`1,981` documents):** **91.3% overall linkage**, and **96%–100% linkage** across council and committee document types (*Moties*, *Amendementen*, *Raadsvoorstellen*, *Collegevoorstellen*, *Besluiten*, *Vragen van raadsleden*, *Bijlagen*, *Agenda's*, *Resumés*, *Toezeggingen*, *Besluitenlijsten*).
- **2025 (`2,100` documents):** **19.7% linkage** (`meeting_item_limit=1000` exhausted after scanning 21 of 131 meetings).
- **2018–2024 (`13,574` documents):** **0.0%–0.6% linkage** (`meeting_scan_limit=250` never reached meetings 251–911+, and monthly `backfill` deadlocked on `allow_output_shrink=false`).

Unlocking full historical correlation and lineage therefore requires bounded, incremental relation backfills rather than a new backend architecture.

---

## Milestones & Issue Backlog (`ORM-01` – `ORM-15`)

Structured issue definitions live in [`docs/backlog/roadmap_issues.yml`](backlog/roadmap_issues.yml) and can be synchronized idempotently to GitHub Milestones, Labels, and Issues via `.github/workflows/sync-issues.yml` or:

```bash
python -m open_ris_monitor.ci.sync_issues --dry-run
GITHUB_TOKEN=... python -m open_ris_monitor.ci.sync_issues --apply
```

### Milestone 1 — Stabilization & Operational Health (`M1`)

Focus: eliminate live frontend/bundle desyncs, fix static freshness reporting, enforce CI TypeScript build parity, and verify upstream Huizen harvest health.

- **ORM-01** *(Completed in Phase 1)* — Fix broken dashboard finding-table fetch URLs (`../data/public/quality/...`), bound/sort `unlinked_documents.json` newest-first, and rebuild `site/assets/build/main.js`.
- **ORM-02** *(Completed in Phase 1)* — Compute dataset freshness (`age_days` and `Vers / Veroudert / Verouderd`) dynamically in the browser from `latest.generated_at` and surface staleness warnings.
- **ORM-03** *(Completed in Phase 1)* — Enforce TypeScript compilation & bundle-drift checks in CI (`validate.yml`, `publish.yml`) and remove unused legacy `site/assets/app.js` and `agenda-browser.js`.
- **ORM-04** *(Completed in Phase 1)* — Repair `discover-ris-api.yml` workflow target/CLI flags and replace placeholder `LICENSE` with full MIT License text.
- **ORM-05** *(Completed in Phase 1)* — Diagnose and restore scheduled Huizen harvests stalled since `2026-11-18` using preflight and bounded diagnostic probes.

### Milestone 2 — Full Historical Lineage & Contract Integrity (`M2`)

Focus: lift total `2018–2026` document-to-meeting correlation from `12.7%` toward `~90%+` safely, decouple routine maintenance from shrink-guard deadlocks, and enforce strict JSON Schema contracts.

- **ORM-06** *(Completed in M2)* — Implement date-windowed / chunked historical meeting backfill (`date_from`/`date_to` or `--meeting-scan-offset`, merged incrementally) and a date-bounded daily `public` relation window (`-60d` to `+60d`, uncapped agenda items per scanned meeting).
- **ORM-07** *(Completed in M2)* — Decouple monthly council organisation harvesting (`organization` profile) from full document replacement and add threshold-aware upstream retraction handling (`quality/retractions.jsonl`) to `harvest_safety.py`.
- **ORM-08** *(Completed in M2)* — Reconcile relation-discovered documents (`orphan_meeting_item_document_relations` -> `0`) via `public_relations.py` / document upsert and filter `is_confidential=True` records across all public exports.
- **ORM-09** *(Completed in M2)* — Populate `Meeting.title` and absolute `Meeting.url`, populate `Relation.source_id`/`target_id`, align `schemas/*.schema.json` with canonical exports, and make `validate_exports.py` fail CI on schema violations.
- **ORM-10** *(Completed in M2)* — Fix `Raadsadviseur` and council-chair role categories, map `Bestuur & Organisatie` groups to `orgaan`, classify `Meeting.body_kind`, set `Documenten` as default viewer section with bidirectional meeting jump links, and add conservative title type fallbacks when `document_type` is `"Overig"`.

### Milestone 3 — Civic Overview, Search & Dossier Lineage (`M3`)

Focus: shift the user experience from raw file tables and dataset telemetry to clear council activity, multi-word search, agenda-item dossiers, and cross-meeting lineage while keeping `Documenten` as the default landing section.

- **ORM-11** *(Completed in M3)* — Introduce a citizen-first **`Overzicht`** view (unified search, upcoming/recent council & committee meetings, latest *Voorstellen*, *Moties/Amendementen*, and *Raadsvragen*), move telemetry/findings (with non-public B&W meeting unlinked classifications) to a **`Datakwaliteit`** tab, and filter by `body_kind` so `Raad + Commissies` are shown by default with a 1-click toggle to include *Collegevergaderingen* / *Conformbesluiten*.
- **ORM-12** *(Completed in M3)* — Upgrade client-side search to tokenized multi-word matching with diacritic folding across documents, meetings, agenda items, and organisation actors; add Year and Orgaan/Commissie (`dmu_name`) filters; sync shareable URL state (`#89`).
- **ORM-13** *(Completed in M3)* — Build bidirectional `Document <-> Agendapunt <-> Vergadering` navigation, sort agenda items by `sequence`/`sort_order` with styled `is_heading` section rows, show sibling **"Dossier bij dit agendapunt"** documents, and render a **"Behandelhistorie (Lineage)"** timeline across `Commissie -> Raadsvergadering`.

### Milestone 4 — Party Attribution & Static Performance Scaling (`M4`)

Focus: connect political parties and council members to their motions, amendments, and questions with honest provenance, and keep initial page loads fast as multi-year exports grow.

- **ORM-14** *(Completed in M4)* — Probed `/documents/{documentId}/persons` on Huizen (confirming it leaks the unscoped global 99-person `/persons` directory and guarding against it via `detect_unscoped_person_subcollection()`), extracted explicitly badged outcome (`Aangenomen`, `Verworpen`, `Ingetrokken`, `Aangehouden`) and disambiguated party/member mentions from official `Motie`, `Amendement`, and `Raadsvraag` titles into `quality/political_attribution.json`, and cross-linked `Organisatie` fracties, raadsleden, and commissies to council instruments and meetings.
- **ORM-15** *(Completed in M4)* — Replaced `fetch(..., { cache: "no-store" })` with manifest-versioned caching (`latest.json` `no-cache` ETag revalidation + `?v={harvest_run_id}` and immutable `?v={documents_archive_hash}`), partitioned `documents_recent.jsonl` (`2025`–`2026`) vs `documents_archive.jsonl` (`2018`–`2024`), and enabled two-stage progressive loading via `loadPublicDataProgressively()` (`#56`, `#58`).

### Milestone 5 — Compact UX, Raadsperiodes & Datakwaliteit v2.1 (`M5`)

Focus: refine visual density, single-row filter ergonomics, political/historical term context (`Raadsperiode`), and actionable data-quality telemetry for `v2.1.0`.

- **ORM-16** *(Completed in M5)* — Consolidate `Documenten` and `Vergaderingen` into single-row toolbars inside the list panel, tuck secondary filters behind a `Filters` toggle with active filter chips, move `Sorteer` / `Per pagina` to pagination, and hide the duplicate `Bestand` column in the table.
- **ORM-17** *(Completed in M5)* — Streamline `Overzicht` with a 3-card horizontal meetings strip, scannable single-row document lists without repeated buttons, and concise display titles stripping administrative boilerplate prefixes.
- **ORM-18** *(Completed in M5)* — Add municipal `Raadsperiode` (`2026–2030`, `2022–2026`, `2018–2022`) filtering cut on council installation dates, replace raw person counts in `Organisatie` with neutral links, and show a factual context note when filtering by party or member.
- **ORM-19** *(Completed in M5)* — Replace the duplicate `Documenten per jaar` line chart on `Datakwaliteit` with yearly linkage coverage (`%`), metadata completeness metrics, governing-body (`body_kind`) distribution, and recent `harvest_runs.jsonl` execution history.
