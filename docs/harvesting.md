# Harvesting

This document describes how Open RIS Monitor harvests, normalizes, validates, and publishes public council information from GemeenteOplossingen while keeping the deployment static, fail-closed, and fork-friendly.

## Source routes

Given a configured GemeenteOplossingen v2 `base_url` (for example `https://ris.gemeenteraadhuizen.nl/api/v2/`), the pipeline uses:

- **Documents**: `GET /documents?limit={limit}&offset={offset}`, `GET /documents/{documentId}`, and `GET /documents/{documentId}/download` (links only, or temporary SHA-256 hashing when `--enrich-checksums` is enabled — PDFs are never committed).
- **Meetings & agenda relations**: `GET /meetings` -> `GET /meetings/{meetingId}` -> `GET /meetings/{meetingId}/meetingitems` -> `GET /meetings/{meetingId}/documents` -> `GET /meetingitems/{meetingItemId}/documents`.
- **Council organisation**: `GET /groups`, `GET /groups/{groupId}/persons`, `GET /persons`, `GET /roles`, and `GET /positions`.

Documents discovered on meeting or agenda-item endpoints that were missing from bounded `/documents` slices are fetched and reconciled into `documents.jsonl` (`public_relations.py`) so relational exports never publish orphan document references, while `confidential: true` items are filtered out.

## Harvest profiles

Profiles are defined in `src/open_ris_monitor/core/config.py` and selected via `--profile`:

| Profile | Mode & bounds | Purpose | Publication behavior |
|---|---|---|---|
| `quick` | `latest`, `10` docs, up to `50` meetings / `200` items | Local smoke test and diagnostics | Not intended for production publication. |
| `public` *(alias `latest`)* | `latest`, `250` docs, `-60d..+60d` meeting date window, uncapped agenda items | Scheduled daily refresh and routine manual updates | Incrementally merges into `data/public/`. |
| `relations_window` | `latest`, `25` docs, up to `1000` meetings in `--meeting-date-from`..`--meeting-date-to` (or `--meeting-scan-offset`), `4` workers | Chunked historical relation backfill (for example per calendar year `2018`–`2025`) | Incrementally merges meetings, agenda items, and relations into `data/public/`. |
| `organization` | `latest`, `25` docs, relations disabled, `include_organization=True` | Standalone council organisation refresh | Refreshes `organization_*.jsonl` while preserving documents and meetings. |
| `backfill` | `full`, all documents, all meetings & agenda items, `include_organization=True` | Full baseline verification & monthly refresh | Replaces exports only after shrink/retraction and schema guards pass. |

## Scheduled cadence & GitHub Actions (`harvest.yml`)

`.github/workflows/harvest.yml` runs three scheduled profiles plus manual `workflow_dispatch`:

| Cron schedule (UTC) | Profile | Purpose |
|---|---|---|
| `23 3 * * *` (daily) | `public` | Rolling daily document, meeting, and agenda refresh (`-60d..+60d`). |
| `17 4 1 * *` (monthly, 1st) | `organization` | Monthly refresh of council fractions, committees, persons, roles, and positions. |
| `41 3 1 * *` (monthly, 1st) | `backfill` | Full monthly baseline refresh with a bounded retraction budget (`max_retracted_identities=10`). |

Non-hourly minutes (`17`, `23`, `41`) prevent synchronized traffic spikes across forks. When forking for another municipality, set the repository variable **`RIS_MUNICIPALITY=<slug>`** (*Settings -> Secrets and variables -> Actions -> Variables*) and pick your own non-hourly cron minutes.

### Manual `workflow_dispatch` inputs

| Input | Purpose | Default |
|---|---|---|
| `municipality` | Municipality config slug (leave empty to use `vars.RIS_MUNICIPALITY` or `huizen`) | `""` |
| `profile` | `quick`, `public`, `relations_window`, `organization`, or `backfill` | `public` |
| `mode` | Optional override (`latest` or `full`) | profile default |
| `limit` / `batch_size` / `max_documents` | Optional explicit pagination bounds | profile default |
| `meeting_date_from` / `meeting_date_to` | Inclusive `YYYY-MM-DD` bounds for `relations_window` slices | `""` |
| `meeting_scan_offset` | Optional `/meetings` offset for chunked scans | `""` |
| `enrich_checksums` / `checksum_max_documents` | Optional temporary PDF download for SHA-256 version tracking | `false` / `"50"` |
| `commit_public` | Commit validated `data/public/` back to branch | `false` |
| `allow_output_shrink` | Manual operator approval for reviewed upstream removals during `backfill` | `false` |

All workflows that can commit to `data/public/` share concurrency group `public-ris-data-${{ github.ref }}` (`cancel-in-progress: false`) and rebase-with-retry before pushing.

## Chunked historical backfill (`relations_window`)

Scanning thousands of historical meetings and nested agenda items in a single run can take tens of minutes. When seeding a fork or extending historical coverage, run bounded yearly `relations_window` slices and merge them incrementally:

```bash
for year in 2018 2019 2020 2021 2022 2023 2024 2025; do
  python -m open_ris_monitor.pipeline.run \
    --municipality huizen \
    --profile relations_window \
    --meeting-date-from "${year}-01-01" \
    --meeting-date-to "${year}-12-31"
done
python -m open_ris_monitor.analysis.generate_public_reports --public-dir data/public
python -m open_ris_monitor.exporters.validate_exports
```

## Preflight, retries, and incident diagnostics

1. **Preflight (`diagnostics/gemeenteoplossingen_preflight.py`)**: runs automatically before every harvest (`--skip-preflight` only when preflight just succeeded in the same workflow). Verifies HTTP status, JSON `Content-Type`, response envelope, and non-empty collection structure on `/documents` and `/meetings`.
2. **Retry/back-off**: retries transient `408`, `429` (respecting `Retry-After`), `500`, `502`, `503`, `504`, and network timeouts with bounded exponential back-off. Resource-level `404` on individual meeting details is logged as source variation; collection-level `403`/`404` or HTML challenge pages fail immediately.
3. **Incident probe (`diagnostics/gemeenteoplossingen_probe.py`)**: triggered automatically in `core` mode when preflight fails in CI, or manually in `full` mode (`Range: bytes=0-0` bounded PDF check + `diagnostic_base_urls` comparison).

## Transactional staging & shrink/retraction safety

Publication in `harvest.yml` is strictly transactional:

1. Copy current `data/public/` into `data/.harvest-staging/public`.
2. Harvest into staging and merge incremental outputs by canonical ID (`harvest_runs.jsonl` is always preserved append-only).
3. Verify identity-aware shrink guards (`pipeline/harvest_safety.py`):
   - Incremental profiles (`public`, `relations_window`, `organization`) must never lose existing canonical document/meeting IDs.
   - Scheduled monthly `backfill` tolerates up to `10` upstream retractions (`<= 5%` of baseline) for routine griffie replacements/AVG redactions, logging every retracted ID to `data/public/quality/retractions.jsonl`.
   - Larger shrinks fail closed unless an operator reviews the diff and dispatches an unbounded `backfill` with `allow_output_shrink=true`.
4. Generate `data/public/quality/*` reports and `documents_recent.jsonl` / `documents_archive.jsonl` shards in staging.
5. Run `validate_exports` against JSON Schemas and referential integrity rules.
6. Promote staging atomically to `data/public/` and commit only if changes exist. Any failure leaves `data/public/` and `latest.generated_at` untouched.

## Related documentation

- [connectors.md](connectors.md)
- [adding-a-municipality.md](adding-a-municipality.md)
- [export-contract.md](export-contract.md)
- [quality.md](quality.md)
- [validatie-ci.md](validatie-ci.md)
