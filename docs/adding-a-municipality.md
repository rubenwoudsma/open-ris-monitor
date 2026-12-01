# Adding a municipality

This guide explains the practical path for adapting Open RIS Monitor to another municipality by forking this repository.

The shortest supported path is another Dutch municipality that uses the **GemeenteOplossingen** v2 REST API. A municipality using a different RIS vendor (such as iBabs or NotuBiz) requires a new connector under `src/open_ris_monitor/connectors/` before the rest of the pipeline and viewer can be reused unchanged.

## What you need first

- A fork or clone of this repository on GitHub.
- Python 3.11 or newer (plus Node.js 20+ only if you modify TypeScript files under `site/src/`).
- A public GemeenteOplossingen API endpoint for the municipality (typically `https://<ris-host>/api/v2/`).
- A stable lowercase municipality slug, for example `huizen`, `hilversum`, or `gooise-meren`.
- The municipality's official CBS code (for example `gm0406`).

## Supported adoption paths

| Situation | Expected effort | Notes |
|---|---:|---|
| Another GemeenteOplossingen municipality with standard v2 API routes | Low | Add `config/municipalities/<slug>.yml` and set `RIS_MUNICIPALITY=<slug>` in GitHub Actions variables. |
| GemeenteOplossingen with route or payload differences | Medium | Configuration plus small connector or normalizer adjustments. |
| Another RIS vendor | High | Implement a new connector producing canonical entities. See [connectors.md](connectors.md). |

Do not treat a new municipality as production-ready until a bounded harvest has run and `validate_exports` has passed.

## Step 1 — Fork and install locally

Fork the repository on GitHub and clone your fork locally:

```bash
git clone https://github.com/<your-account>/open-ris-monitor.git
cd open-ris-monitor
python -m pip install --upgrade pip
python -m pip install -e ".[dev]"
```

Run the baseline checks before changing anything:

```bash
ruff check .
mypy src
python -m pytest
```

## Step 2 — Choose the municipality slug

Use a stable lowercase slug containing ASCII letters, digits, and hyphens only:

```text
huizen
hilversum
gooise-meren
```

The slug is used in `config/municipalities/<slug>.yml`, canonical public IDs (`<slug>-document-<source_id>`), CLI `--municipality`, and `data/public/latest.json`. Changing it later changes public IDs, so choose it carefully up front.

## Step 3 — Copy `example.yml` to your municipality profile

Copy the template configuration:

```bash
cp config/municipalities/example.yml config/municipalities/my-municipality.yml
```

Fill in the required fields (`municipality.id`, `municipality.name`, `municipality.slug`, `source_system.id`, and `source_system.base_url`):

```yaml
municipality:
  id: gm0000
  name: My Municipality
  slug: my-municipality
  country: NL
  timezone: Europe/Amsterdam
  website_url: https://www.my-municipality.nl
  ris_url: https://ris.my-municipality.nl
  # Optional: only needed for merged municipalities (herindelingsgemeenten)
  # whose council election dates differ from the standard Dutch late-March 4-year cycle:
  # council_terms:
  #   - value: "term:2026-2030"
  #     label: "Raadsperiode 2026–2030"
  #     start_date: "2026-04-01"
  #     end_date: "2030-03-31"

source_system:
  id: my-municipality-gemeenteoplossingen
  vendor: GemeenteOplossingen
  connector: gemeenteoplossingen
  api_version: v2
  base_url: https://ris.my-municipality.nl/api/v2/
  timeout_seconds: 30
  retry_attempts: 3
  retry_backoff_seconds: 1.0
  max_retry_delay_seconds: 60.0
  user_agent: OpenRISMonitor/2.1 (+https://github.com/your-account/open-ris-monitor)
  allowed_redirect_hosts: []

harvest:
  strategy: document_first
  fetch_limit: 500
  download_documents_temporarily: false
  extract_text: false

storage:
  mode: metadata_only
  commit_raw_api: false
  commit_pdf_files: false

publication:
  formats:
    - jsonl
    - json
  github_pages: true
```

Keep `commit_pdf_files: false`. Open RIS Monitor never stores PDFs in Git.

### How viewer customization works automatically

You do **not** need to edit `site/index.html` or TypeScript code for a new municipality:

- `municipality.name` and `municipality.slug` are exported to `data/public/latest.json` (`municipality_name` and `municipality`).
- On load, the viewer updates `<title>`, the top-bar `Gemeente <Name>` label, `#page-title`, and metadata cards automatically.
- Subject-lineage stopwords and political Q&A topic stopwords dynamically include the active municipality name and slug.
- Fraction matching (`Partij vermeld in titel`) dynamically reads `organization_groups.jsonl` (`type: fractie`) and strips local suffixes such as `D66 <Municipality>` -> `D66`.
- Council-term filtering (`Raadsperiode`) uses standard Dutch 4-year council terms (`2018–2022`, `2022–2026`, `2026–2030`) by default and overrides them automatically when `municipality.council_terms` is present in the profile.

## Step 4 — Verify the source API with preflight

Confirm that the public GemeenteOplossingen API exposes the standard v2 routes:

```text
GET /documents
GET /documents/{documentId}
GET /documents/{documentId}/download
GET /meetings
GET /meetings/{meetingId}
GET /meetings/{meetingId}/documents
GET /meetings/{meetingId}/meetingitems
GET /meetingitems/{meetingItemId}
GET /meetingitems/{meetingItemId}/documents
GET /groups
GET /groups/{groupId}/persons
GET /persons
GET /roles
GET /positions
```

Run the preflight check before your first harvest:

```bash
python -m open_ris_monitor.diagnostics.gemeenteoplossingen_preflight \
  --municipality my-municipality \
  --output data/diagnostics/preflight.json
```

If preflight fails or you need to inspect endpoint behavior in detail, run the bounded diagnostic probe:

```bash
python -m open_ris_monitor.diagnostics.gemeenteoplossingen_probe \
  --municipality my-municipality \
  --scope core \
  --output data/diagnostics/probe.json
```

Do not add silent fallbacks from a failed route to a guessed path.

## Step 5 — Seed initial data locally (or via workflow dispatch)

Note: when switching a clone that currently holds Huizen's `data/public/` baseline to a brand-new municipality for the very first time, clear `data/public/` (or run your initial `backfill` with `--allow-output-shrink` / fresh staging) so the fail-closed identity guard does not compare your municipality's IDs against `huizen-*` IDs.

1. Run a small smoke test first:

```bash
python -m open_ris_monitor.pipeline.run \
  --municipality my-municipality \
  --profile quick
```

2. Fetch council organisation context (fractions, council members, committees, roles, and positions):

```bash
python -m open_ris_monitor.pipeline.run \
  --municipality my-municipality \
  --profile organization
```

3. Seed full documents and historical meeting/agenda relations. Either run `--profile backfill` directly, or load all documents once and backfill historical relation windows year-by-year using `relations_window`:

```bash
python -m open_ris_monitor.pipeline.run \
  --municipality my-municipality \
  --profile relations_window \
  --meeting-date-from 2024-01-01 \
  --meeting-date-to 2024-12-31
```

## Step 6 — Generate public reports & progressive shards

Generate the quality reports (`summary.json`, `dashboard.json`, `unlinked_documents.json`, `meetings_without_documents.json`, `political_attribution.json`) and progressive document shards (`documents_recent.jsonl` and `documents_archive.jsonl`):

```bash
python -m open_ris_monitor.analysis.generate_public_reports \
  --public-dir data/public
```

## Step 7 — Validate the public export contract

```bash
python -m open_ris_monitor.exporters.validate_exports
```

Verify that:

- all JSONL and JSON files validate against `schemas/*.schema.json`;
- `data/public/latest.json` shows your `municipality`, `municipality_name`, and `municipality_id`;
- no `is_confidential: true` records, raw dumps (`data/raw/`), or PDFs exist in `data/public/`.

## Step 8 — Configure GitHub Actions (`RIS_MUNICIPALITY`) & GitHub Pages

1. In your GitHub fork, open **Settings -> Secrets and variables -> Actions -> Variables** and create a repository variable:

   ```text
   Name:  RIS_MUNICIPALITY
   Value: my-municipality
   ```

   `.github/workflows/harvest.yml`, `.github/workflows/discover-ris-api.yml`, and `.github/workflows/discover-ris-relations.yml` read `vars.RIS_MUNICIPALITY` automatically on both scheduled runs and manual `workflow_dispatch` runs (when the `municipality` input is left blank).

2. Adjust the cron minutes in `.github/workflows/harvest.yml` (for example `19 3 * * *`, `33 4 1 * *`, `47 3 1 * *`) so multiple forks do not hit GemeenteOplossingen at the exact same minute.

3. Open **Settings -> Pages** and set **Build and deployment -> Source** to **GitHub Actions**. `.github/workflows/publish.yml` builds the TypeScript viewer, verifies bundle parity, and deploys the root repository (`site/` + `data/public/`) to GitHub Pages whenever `main` updates.

## Troubleshooting checklist

- **KeyError on `id`**: verify both `municipality.id` and `source_system.id` are set in `config/municipalities/<slug>.yml`.
- **Shrink guard rejects first run on a fork**: `data/public/` still contains `huizen-*` records from upstream; clear `data/public/` before seeding the new municipality baseline.
- **403 or HTML challenge page**: inspect WAF / reverse-proxy policy with the municipality or supplier (`gemeenteoplossingen_probe`).
- **HTTP 500 on `/groups`**: some GemeenteOplossingen instances fail on large `/groups` pages; the connector automatically falls back to smaller page sizes and skips broken individual group sub-routes where safe.
- **Unscoped `/documents/{id}/persons`**: some GemeenteOplossingen deployments return the entire council directory on document person subroutes; `detect_unscoped_person_subcollection()` automatically blocks false attributions and falls back to explicit title provenance.

## Related documentation

- [connectors.md](connectors.md)
- [harvesting.md](harvesting.md)
- [export-contract.md](export-contract.md)
- [quality.md](quality.md)
- [development.md](development.md)
