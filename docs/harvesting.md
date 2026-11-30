# Harvesting

This document describes how Open RIS Monitor harvests, normalizes and publishes public council information for the Huizen reference implementation.

Open RIS Monitor remains deliberately lightweight:

- static site only;
- no backend;
- no database;
- no PDF storage in Git;
- compact JSONL publication;
- reproducible GitHub Actions workflows.

## Source basis

The Huizen implementation uses the GemeenteOplossingen API.

Base URL:

```text
https://ris.gemeenteraadhuizen.nl/api/v2/
```

Important document routes:

```text
GET /documents?limit={limit}&offset={offset}
GET /documents/{documentId}
GET /documents/{documentId}/download
```

PDF files are not stored in Git. Downloads may be used temporarily for derived metadata, such as checksums, after which only compact metadata is kept.

## Proven route groups

Useful GemeenteOplossingen route groups include:

```text
/documents
/meetings
/dmus
/events
/meetingsessions
```

Useful nested relation routes include:

```text
/meetings/{meetingId}
/meetings/{meetingId}/documents
/meetings/{meetingId}/meetingitems
/meetingitems/{meetingItemId}
/meetingitems/{meetingItemId}/documents
```

## Relation discovery

The normal documented relation chain is:

```text
/meetings -> /meetings/{meetingId}/meetingitems -> /meetings/{meetingId}/documents -> /meetingitems/{meetingItemId}/documents
```

The legacy `/meetingsessions` route remains isolated for diagnostics and backwards compatibility, but normal relation discovery uses the documented `/meetings` collection.

Important observations:

- not every meeting ID resolves through every detail route;
- a genuine resource-level 404 on a meeting detail can be source variation and should not always fail the harvest;
- collection-level 404 responses are structural failures and are not treated as empty data;
- meeting items can provide enough fields for agenda context;
- documents can be linked at meeting level and meeting-item level;
- relation routes are not a complete substitute for the general document collection unless coverage is proven.

## Harvest profiles

The CLI supports operational profiles with `--profile`.

| Profile | Purpose | Typical use | Publication behavior |
|---|---|---|---|
| `quick` | Smoke test and diagnostics | Local checks, small CI-like verification | Not intended as normal publication source. |
| `public` | Regular public dataset update (`-60d..+60d` meeting window, uncapped agenda items) | Scheduled daily harvest and normal manual update | Incrementally merges into `data/public/`. |
| `relations_window` | Historical meeting/agenda relation slice (`--meeting-date-from` / `--meeting-date-to` or `--meeting-scan-offset`) | Chunked historical backfill (e.g. per calendar year `2018`–`2025`) | Incrementally merges relation exports into `data/public/`. |
| `organization` | Standalone council organisation refresh (`/groups`, `/persons`, `/roles`, `/positions`) | Monthly scheduled refresh (`17 4 1 * *`) or manual update | Authoritatively refreshes `organization_*.jsonl` while preserving documents and meetings. |
| `backfill` | Full baseline recomputation | Monthly scheduled backfill (`41 3 1 * *`) or manual workflow dispatch | Full rebuild with shrink/retraction protection. |

All normal public profiles are expected to include relation exports unless a diagnostic flag disables them.

## Important public outputs

```text
data/public/documents.jsonl
data/public/document_versions.jsonl
data/public/harvest_runs.jsonl
data/public/meetings.jsonl
data/public/meeting_items.jsonl
data/public/meeting_documents.jsonl
data/public/meeting_item_documents.jsonl
data/public/latest.json
data/public/quality/summary.json
data/public/quality/issues.jsonl
```

`latest.json` is the operational manifest for the latest generated public dataset. It should contain output paths, totals, generation timestamp, relation status and run profile information.

`harvest_runs.jsonl` is operational history, not an authoritative snapshot of the upstream RIS. Full and incremental harvests therefore preserve earlier run records and append the current run by stable run ID. A source backfill must never erase successful local harvest history merely because the source dataset itself is being rebuilt.

## Latest, public and backfill

Use `quick` for fast local confidence.

Use `public` for the live dataset. Scheduled daily GitHub Actions runs use this profile.

Use `backfill` for initial historical loading, controlled historical extension, recovery after a longer gap or the monthly scheduled full refresh. The profile deliberately leaves `meeting_item_limit` unbounded. A reviewed full backfill can become the new public baseline, so relation harvesting must not stop silently at an arbitrary agenda-item cap. This makes a backfill more expensive than the daily `public` profile and is intentional.

Do not schedule daily backfills. A `latest` or recent-window style run must not shrink the full public dataset accidentally. The intended behavior is to update recent information while preserving the broader public output unless a full or backfill run is deliberately performed.

## Cadence policy

The standard operational cadence is:

```text
daily public harvest
monthly full/backfill harvest
manual backfill when needed
```

Recommended scheduled crons for the Huizen reference implementation:

```text
23 3 * * *
41 3 1 * *
```

The first schedule runs the daily public refresh around 03:23 UTC. The second schedule runs a monthly backfill on the first day of the month around 03:41 UTC.

The non-hourly minutes are intentional. They reduce the chance that multiple forks hit the same upstream API at the exact same time.

Hourly harvesting is not the default because municipal council information generally does not change hourly, while hourly runs increase GitHub Actions usage and upstream API pressure. Weekly harvesting is not ideal as a default because agendas and documents can still change in the days before a meeting.

Forks should choose their own non-hourly minute for both schedules. Good random minutes include:

```text
17, 23, 41 or 52
```

## GitHub Actions workflow

The harvest workflow lives at:

```text
.github/workflows/harvest.yml
```

It supports:

1. scheduled daily public runs;
2. scheduled monthly backfill runs;
3. manual `workflow_dispatch` runs.

Scheduled runs are resolved inside the workflow:

| Trigger | Profile | Publication |
|---|---|---|
| `23 3 * * *` | `public` | commits `data/public/` |
| `41 3 1 * *` | `backfill` | commits `data/public/` |

Manual runs can be used for quick tests, public recovery runs or backfills. Manual publication remains opt-in through `commit_public`.

## Manual workflow inputs

Typical inputs:

| Input | Purpose | Typical value |
|---|---|---|
| `municipality` | Municipality profile slug | `huizen` |
| `profile` | Harvest profile | `quick`, `public`, `backfill` |
| `mode` | Optional explicit override for profile mode | empty, `latest`, `full` |
| `limit` | Optional explicit latest limit | empty or `25` |
| `batch_size` | Optional explicit full batch size | empty or `100` |
| `max_documents` | Optional explicit full limit | empty for profile default |
| `enrich_checksums` | Temporarily download selected PDFs for checksums | `false` |
| `checksum_max_documents` | Maximum checksum-enriched documents | `50` |
| `commit_public` | Commit generated `data/public/` output | `false` for manual tests, `true` for intentional publication |

## Concurrency and push safety

The harvest workflow uses a shared GitHub Actions concurrency group for workflows that can commit public data or public quality reports back to the branch.

Current shared group:

```yaml
concurrency:
  group: public-ris-data-${{ github.ref }}
  cancel-in-progress: false
```

The shared group is used by the scheduled harvest workflow and by relation-discovery workflows when they are allowed to commit a report under `data/public/quality/`. This prevents a daily public harvest, monthly backfill and manual diagnostic report commit from pushing to the same branch at the same time.

Policy intent:

```text
cancel-in-progress: false
```

A second run should wait rather than interrupting a run midway. The active run is allowed to finish, and the queued run can publish after it has an up-to-date branch.

Commit steps should also skip no-op pushes. When a commit is needed, the workflow rebases on the target branch before pushing and retries once after a rejected push. This is intentionally conservative: it avoids force-pushes, keeps manual dispatch possible and fails visibly if a real merge conflict appears.

## Retry and back-off policy

The connector should retry temporary upstream problems with limited exponential back-off.

Retryable examples:

```text
408 Request Timeout
429 Too Many Requests
500 Internal Server Error
502 Bad Gateway
503 Service Unavailable
504 Gateway Timeout
connect timeout
read timeout
temporary network failures
```

If the upstream returns `Retry-After`, respect it.

Do not blindly retry normal client errors:

```text
400 Bad Request
401 Unauthorized
403 Forbidden
404 Not Found
```

Exception: a 404 on a meeting detail route can be source variation during relation harvesting. That should be handled without failing the entire harvest when other useful data remains available.

## Stop criteria

A harvest stops when:

1. the profile window or configured limits are processed;
2. explicit CLI limits are reached;
3. the upstream returns no more records;
4. a non-recoverable connector error occurs;
5. export validation or integrity validation fails.

Explicit CLI parameters should override profile defaults. This makes bounded runs possible without creating new profiles.

Example:

```bash
python -m open_ris_monitor.pipeline.run \
  --municipality huizen \
  --profile public \
  --max-documents 100 \
  --meeting-scan-limit 100
```

## Preflight and incident probe

Every full harvest now starts with a cheap preflight before writing raw state or public exports. The required checks request one document and one meeting and verify HTTP status, JSON Content-Type, the response envelope and the minimum expected list structure.

Run it locally:

```bash
python -m open_ris_monitor.diagnostics.gemeenteoplossingen_preflight \
  --municipality huizen \
  --output data/diagnostics/preflight.json
```

When preflight fails in GitHub Actions, the workflow runs a seven-request `core` probe with only the normal project User-Agent. It checks the API root, collection routes and trailing-slash behavior without turning every scheduled outage into a broad scan.

Run the complete probe manually when diagnosing an incident. The `full` scope also uses known object identifiers from the last valid public dataset and checks document detail, a bounded download range and relation routes. The document download probe sends `Range: bytes=0-0` and reads at most one 512-byte chunk.

```bash
python -m open_ris_monitor.diagnostics.gemeenteoplossingen_probe \
  --municipality huizen \
  --public-dir data/public \
  --scope full \
  --output data/diagnostics/probe.json
```

The full probe compares the normal project User-Agent with a common browser-like User-Agent only to diagnose client-dependent access. Harvesting always uses the explicit project User-Agent. A browser identity is never used as a fallback or access-control workaround.

A known API version or base-path candidate can be compared explicitly without changing the harvest profile:

```bash
python -m open_ris_monitor.diagnostics.gemeenteoplossingen_probe \
  --municipality huizen \
  --scope core \
  --no-include-browser-user-agent \
  --additional-base-url https://ris.gemeenteraadhuizen.nl/api/v1/ \
  --output data/diagnostics/probe-v1-v2.json
```

Known candidates can also be listed as `source_system.diagnostic_base_urls` in the municipality profile. The Huizen profile compares the currently configured v2 base URL with the v1 base URL used by the current Open State source configuration. These candidates are diagnostic only. They do not enable a fallback and cannot select a route for publication.

`--additional-base-url` remains available for one-off comparisons that should not be committed to municipality configuration.

## Transactional publication

The workflow treats publication as a transaction:

1. preflight the upstream API;
2. copy the current public dataset into `data/.harvest-staging/public`;
3. harvest into staging;
4. merge incremental output with the current baseline using stable record identities;
5. reject zero records, loss of stable identities, malformed data and invalid metadata;
6. allow row-count compaction only when all existing stable identities are still present;
7. generate quality reports and validate schemas in staging;
8. promote staged raw and public directories with rollback support;
9. commit only after promotion succeeds.

A failure before promotion leaves `data/public` and its `generated_at` metadata unchanged. The staging and diagnostic paths are excluded from Git.

## Failure policy

The pipeline should fail closed.

The shrink guard is identity-aware. A lower physical row count is not by itself a failure when
the difference is fully explained by duplicate records being compacted and every existing stable
identity is still present. A disappearing stable identity remains a failure by default, even when
new records keep the total row count equal or higher.

For scheduled monthly `backfill` runs, a conservative retraction budget (`--max-retracted-identities 10`, capped at `<= 5%` of baseline identities) tolerates routine municipal griffie retractions (such as deleted draft attachments or replaced AVG/anonymized PDFs) without deadlocking maintenance runs. Every accepted upstream retraction is recorded with timestamp and stable IDs in `data/public/quality/retractions.jsonl`. Larger shrink events still fail closed and require manual inspection with `allow_output_shrink=true`.

That means:

- an upstream outage must not produce a successful empty publication;
- a zero-record dataset is not a valid success when records are expected;
- invalid JSONL or schema-incompatible output must not be published;
- the previous successful publication remains the public reference after a failure;
- the GitHub Action should fail visibly so maintainers can act.

## Success criteria

A harvest is successful when:

1. the run ends without non-recoverable connector errors;
2. public JSONL files are generated;
3. `data/public/latest.json` exists;
4. `latest.json` references existing output files;
5. relational exports are present for normal public runs;
6. quality reports are generated;
7. export validation succeeds;
8. no PDF files are included in public output;
9. scheduled runs commit only allowed public output.

## Commit policy

Allowed:

```text
data/public/
```

Not allowed:

```text
data/raw/
*.pdf
large temporary downloads
local caches
```

Raw harvest output may be uploaded as a short-lived GitHub Actions artifact, but should not be stored as permanent Git data.

## Recovery policy

After a failed scheduled run:

1. inspect the GitHub Actions logs;
2. determine whether it is upstream outage, rate limiting, validation failure or code failure;
3. run `quick` manually to test the connector;
4. run `public` manually if the source is healthy;
5. use `backfill` when a longer period must be rebuilt.

Run a manual backfill when:

- a scheduled monthly backfill failed and the upstream source is healthy again;
- a longer outage left gaps in the public dataset;
- a new relation-harvest improvement needs to rebuild historical coverage;
- the upstream RIS intentionally removed historical public records;
- a new municipality fork is seeded for the first time.

### Controlled output shrink approval

`workflow_dispatch` exposes `allow_output_shrink`, default `false`. It is deliberately restricted
to a manual `backfill` profile using full, unbounded mode. `max_documents` must therefore remain
empty or `0`, and the standard backfill profile must keep relation harvesting unbounded at meeting-item
level. Scheduled daily and monthly runs always keep the override disabled.

Use the override only after a normal backfill has failed on missing stable identities and the log
has been reviewed. The safety error reports raw row counts, unique identity counts, the number of
missing identities and a bounded sample of identifiers. It does not log document titles.

A typical recovery sequence is:

1. run a manual `backfill` with `commit_public=false` and `allow_output_shrink=false`;
2. confirm from the harvest summary that documents and relation traversal completed without an
   artificial profile cap;
3. inspect the reported missing identities and confirm that the upstream source intentionally no
   longer publishes them;
4. rerun the same `backfill` with `allow_output_shrink=true` and `commit_public=true` only when the
   reviewed shrink should become the new public baseline.

Do not use the override for `quick`, `latest` or `public` runs. Those profiles must preserve the
existing historical identity set. Do not overwrite a healthy historical dataset with a failing or
empty run.

## Forking policy

Forks can reuse the same workflow when:

- a municipality profile exists under `config/municipalities/`;
- the connector supports the needed source routes;
- the fork chooses its own GitHub Actions schedules;
- the cron uses a non-hourly minute.

Recommended random minutes for forks:

```text
17, 23, 41 or 52
```

## Related documentation

- [connectors.md](connectors.md)
- [adding-a-municipality.md](adding-a-municipality.md)
- [export-contract.md](export-contract.md)
- [quality.md](quality.md)
- [validatie-ci.md](validatie-ci.md)

## Organisation harvest cadence

Organisation data usually changes less frequently than documents and meeting agendas. The default daily public harvest therefore does not refetch organisation endpoints. The monthly backfill profile includes organisation harvesting by default and writes the public organisation JSONL files.

Manual runs can still override this with `--include-organization` or `--no-include-organization`. Missing organisation exports are treated as optional by the static viewer.
