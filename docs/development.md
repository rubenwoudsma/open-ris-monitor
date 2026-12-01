# Development

This document describes local Python and TypeScript development, verification commands, and repository hygiene for Open RIS Monitor.

## Requirements

- Python 3.11 or newer;
- Node.js 20 or newer (when editing TypeScript viewer code under `site/src/`);
- Git;
- internet access only when running live RIS preflight or harvest commands (all unit and integration tests run offline).

## Setup

Install Python package and development tools (`pytest`, `ruff`, `mypy`):

```bash
python -m pip install --upgrade pip
python -m pip install -e ".[dev]"
```

Install TypeScript compiler dependencies when working on the viewer:

```bash
npm ci
```

## Local verification suite

Run all checks enforced by CI before pushing:

```bash
# Python formatting, linting, and static type checking
ruff format --check .
ruff check .
mypy src

# Unit & E2E tests
python -m pytest

# Public export & JSON Schema contract validation
python -m open_ris_monitor.exporters.validate_exports

# TypeScript viewer compilation (writes to site/assets/build/)
npx tsc -p tsconfig.json
```

Note: `site/assets/build/*.js` is committed to Git so GitHub Pages and local `python -m http.server` can serve the static site directly, while CI (`validate.yml` and `publish.yml`) verifies that `npx tsc -p tsconfig.json` produces zero uncommitted diff against `site/assets/build/`.

## Previewing the static viewer locally

Start a local static HTTP server from the repository root (so relative `../data/public/` paths resolve identically to GitHub Pages):

```bash
python -m http.server 8000
```

Then open `http://localhost:8000/site/index.html`.

## Running local harvests & report generation

1. Check upstream RIS API health:

```bash
python -m open_ris_monitor.diagnostics.gemeenteoplossingen_preflight \
  --municipality huizen
```

2. Run a fast smoke test (`quick`) or bounded `public` refresh:

```bash
python -m open_ris_monitor.pipeline.run --municipality huizen --profile quick
```

(Tip: you can also set `RIS_MUNICIPALITY=<slug>` in your environment to change the default `--municipality` target.)

3. Regenerate quality reports, political attribution, and progressive shards (`documents_recent.jsonl` / `documents_archive.jsonl`):

```bash
python -m open_ris_monitor.analysis.generate_public_reports --public-dir data/public
python -m open_ris_monitor.exporters.validate_exports
```

## Repository hygiene

Never commit:

```text
data/raw/
data/.harvest-staging/
*.pdf
node_modules/
.venv/
```

Always inspect `git status --short` before committing, and only include `data/public/` changes when intentionally updating published dataset artifacts or manifests.

## Related documentation

- [README.md](../README.md)
- [architecture.md](architecture.md)
- [adding-a-municipality.md](adding-a-municipality.md)
- [validatie-ci.md](validatie-ci.md)
- [export-contract.md](export-contract.md)
