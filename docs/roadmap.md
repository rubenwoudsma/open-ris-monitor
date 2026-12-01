# Roadmap

Open RIS Monitor evolves conservatively around one non-negotiable architectural principle: **a forkable, zero-backend, zero-database static data pipeline and viewer published on GitHub Pages**.

## Architectural Guardrails

All milestones preserve these constraints:

- static site only (no runtime server, no database);
- compact, schema-validated JSONL and JSON public contracts under `data/public/`;
- no PDF storage in Git and no OCR / PDF text-extraction dependencies;
- fail-closed transactional staging (`data/.harvest-staging`) before promotion;
- honest provenance: never invent unsupported relations or political voting behavior;
- municipality-specific, easily forkable GitHub Actions deployments (`config/municipalities/<slug>.yml` + `vars.RIS_MUNICIPALITY`).

## Key Baseline Insight: Relation Coverage (November 2026)

Analysis of the Huizen public dataset (`17,655` documents across `2018–2026`) proved that the initial `12.65%` meeting-relation coverage was caused by **harvest windowing**, not missing links in the GemeenteOplossingen API. Introducing bounded `relations_window` slices (`M2`) lifted multi-year relation coverage across `745` meetings and `8,187` agenda items (`11,106` linked documents, with remaining unlinked pre-2023 documents largely consisting of executive *College B&W* decisions without public B&W meetings).

---

## Completed Milestones & Issue Backlog (`ORM-01` – `ORM-19`)

Structured issue definitions live in [`docs/backlog/roadmap_issues.yml`](backlog/roadmap_issues.yml) and are synchronized idempotently to GitHub Milestones, Labels, and Issues via `.github/workflows/sync-issues.yml`:

```bash
python -m open_ris_monitor.ci.sync_issues --dry-run
GITHUB_TOKEN=... python -m open_ris_monitor.ci.sync_issues --apply
```

### Milestone 1 — Stabilization & Operational Health (`M1`)

- **ORM-01** *(Completed)* — Fix dashboard finding-table fetch URLs (`../data/public/quality/...`), bound/sort `unlinked_documents.json` newest-first, and rebuild `site/assets/build/`.
- **ORM-02** *(Completed)* — Compute dataset freshness (`age_days` and `Actueel / Veroudert / Verouderd`) dynamically in the browser from `latest.generated_at`.
- **ORM-03** *(Completed)* — Enforce TypeScript compilation & bundle-drift checks in CI (`validate.yml`, `publish.yml`) and remove legacy unused JS files.
- **ORM-04** *(Completed)* — Repair `discover-ris-api.yml` workflow CLI flags and add full MIT `LICENSE`.
- **ORM-05** *(Completed)* — Restore scheduled Huizen harvests with preflight and bounded diagnostic probes.

### Milestone 2 — Full Historical Lineage & Contract Integrity (`M2`)

- **ORM-06** *(Completed)* — Implement date-windowed historical meeting backfill (`relations_window` with `--meeting-date-from`/`--meeting-date-to`) and rolling `-60d..+60d` daily `public` relation windows.
- **ORM-07** *(Completed)* — Decouple monthly council organisation harvesting (`organization` profile, `17 4 1 * *`) and add bounded monthly retraction tracking (`quality/retractions.jsonl`).
- **ORM-08** *(Completed)* — Reconcile relation-discovered documents (`0` orphan relations) and filter `is_confidential=True` records across all public exports.
- **ORM-09** *(Completed)* — Populate `Meeting.title` / `Meeting.url` and canonical `Relation.source_id`/`target_id`, align `schemas/*.schema.json`, and enforce schema validation in CI.
- **ORM-10** *(Completed)* — Refine council role/group categories, classify `Meeting.body_kind`, set `Documenten` as default viewer section, and add conservative `"Overig"` title type fallbacks.

### Milestone 3 — Civic Overview, Search & Dossier Lineage (`M3`)

- **ORM-11** *(Completed)* — Introduce the `Overzicht` view, move dataset telemetry to `Datakwaliteit`, and default meeting scopes to `Raad & commissies` with 1-click *College B&W* toggles.
- **ORM-12** *(Completed)* — Upgrade client-side search to multi-word diacritics-folded matching with year, governing-body, and URL-hash state support.
- **ORM-13** *(Completed)* — Build bidirectional `Document <-> Agendapunt <-> Vergadering` navigation, natural agenda numbering/headings, sibling agenda dossier lists, and cross-meeting **Behandelroute** lineage timelines.

### Milestone 4 — Party Attribution & Static Performance Scaling (`M4`, `v2.0.0`)

- **ORM-14** *(Completed)* — Guard against unscoped `/documents/{id}/persons` leaks (`detect_unscoped_person_subcollection`), extract provenance-badged outcomes and party/member mentions into `quality/political_attribution.json`, and add cross-links from `Organisatie`.
- **ORM-15** *(Completed)* — Implement manifest-versioned HTTP caching (`?v={harvest_run_id}` and `?v={documents_archive_hash}`) and two-stage progressive loading (`documents_recent.jsonl` + background `documents_archive.jsonl`).

### Milestone 5 — Compact UX, Raadsperiodes & Datakwaliteit v2.1 (`M5`, `v2.1.0`–`v2.1.2`)

- **ORM-16** *(Completed)* — Consolidate `Documenten` and `Vergaderingen` into single-row filter bars with collapsible `Filters` drawers and removable active filter chips.
- **ORM-17** *(Completed)* — Streamline `Overzicht` into a compact 3-column civic layout with cleaned display titles.
- **ORM-18** *(Completed)* — Add municipal `Raadsperiode` (`2026–2030`, `2022–2026`, `2018–2022`) filtering, neutral uncounted cross-links in `Organisatie`, and factual context notes on party/person filters.
- **ORM-19** *(Completed)* — Upgrade `Datakwaliteit` with yearly linkage coverage (`%`), metadata completeness (`%`), governing-body distribution, and `harvest_runs.jsonl` history.
- **Post-M5 patches (`v2.1.1` & `v2.1.2`)** *(Completed)* — Fix CSS Grid bar-chart overflow, pair written council questions with college answer letters (`Beantwoord` / `Open beantwoording →`), surface `Met besluitblad · uitslag in PDF` on voted motions/amendments without title stamps, decouple municipality branding/council terms/`vars.RIS_MUNICIPALITY` for zero-code forks, and refresh all project documentation.

---

## Future Candidate Directions (Post-v2.1)

Future work remains strictly optional and conservative:

- **Optional in-browser PDF preview (`#98`)**: lightweight opt-in iframe/modal preview link next to external PDF downloads without storing PDFs in Git.
- **Additional GemeenteOplossingen fork validations**: test `config/municipalities/<slug>.yml` profiles against sibling Dutch municipalities and document any new route variations.
- **Second vendor connector (e.g. iBabs or NotuBiz)**: only when a concrete target municipality requires it, mapping into the existing `data/public/` contract.
