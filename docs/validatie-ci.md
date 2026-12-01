# Validation and CI

This document describes the automated validation and CI/CD workflows protecting Open RIS Monitor. (The filename `validatie-ci.md` is preserved to keep existing links stable.)

## Goal

Because the static viewer and downstream users read `data/public/` directly without a backend, CI validation guarantees:

1. valid UTF-8 JSON and JSONL syntax across every exported file;
2. strict compliance with `schemas/*.schema.json` and `models/reports.py` generated schemas;
3. `100%` referential integrity across `meetings.jsonl`, `meeting_items.jsonl`, `documents.jsonl`, and relation tables;
4. zero `is_confidential: true` leaks and zero `.pdf` files in `data/public/`;
5. fail-closed protection against empty upstream responses or unexpected dataset shrink;
6. zero drift between TypeScript sources (`site/src/*.ts`) and committed ES module bundles (`site/assets/build/*.js`).

## GitHub Actions workflows

| Workflow | File | Trigger | What it checks / does |
|---|---|---|---|
| **Validate** | `.github/workflows/validate.yml` | Push & PR | Runs `ruff format --check .`, `ruff check .`, `mypy src`, `pytest`, `generate_schemas` drift check, `npx tsc -p tsconfig.json` bundle-drift check, and `validate_exports`. |
| **Harvest** | `.github/workflows/harvest.yml` | Cron (`public`, `organization`, `backfill`), Manual dispatch, Code push/PR | Runs code checks on Python/workflow edits; on schedule or manual dispatch, runs preflight, harvests into `data/.harvest-staging`, enforces shrink/retraction guards, generates reports & shards, validates exports, and commits `data/public/`. |
| **Publish GitHub Pages** | `.github/workflows/publish.yml` | Push to `main`, Manual dispatch | Compiles TypeScript (`npx tsc -p tsconfig.json`), verifies bundle parity, and deploys the static site + `data/public/` to GitHub Pages. |
| **Sync Roadmap Issues** | `.github/workflows/sync-issues.yml` | Push to `docs/backlog/roadmap_issues.yml`, Manual dispatch | Validates `roadmap_issues.yml` (including GitHub's 100-char label description limit) and idempotently syncs Milestones, Labels, and Issues. |
| **Publish GitHub Release** | `.github/workflows/release.yml` | Tag push `v*.*.*`, Manual dispatch | Verifies `pyproject.toml` / `package.json` version parity and publishes the GitHub Release using `docs/releases/vX.Y.Z.md`. |

## Local validation commands

Run the exact same checks locally before opening a PR or tagging a release:

```bash
ruff format --check .
ruff check .
mypy src
python -m pytest
python -m open_ris_monitor.exporters.generate_schemas --schema-dir schemas
npx tsc -p tsconfig.json
python -m open_ris_monitor.exporters.validate_exports
git diff --exit-code schemas/ site/assets/build/
```

## Test suite coverage

The automated test suite (`tests/`, `260+` offline tests) covers:

- **Connector & transport guards**: HTTP error categorization, HTML/challenge-page rejection, `Retry-After` handling, redirect allowlisting, incomplete pagination detection, and unscoped `/documents/{id}/persons` leak detection.
- **Normalization & classification**: canonical document type mapping, `"Overig"` title/filename fallbacks, governing-body (`body_kind`) classification, confidentiality filtering, and council role/group categorization.
- **Relational & harvest safety**: transactional staging, incremental upsert merging, orphan relation reconciliation, identity-aware shrink guards, and bounded monthly retraction logging (`retractions.jsonl`).
- **Frontend logic & progressive HTTP E2E**: Node ESM unit tests for search, `Raadsperiode` terms (default and custom overrides), dossier subject-stem lineage, provenance attribution, and Q&A answer pairing, plus local HTTP E2E tests serving `site/` + `data/public/`.
- **Import boundaries & governance**: strict layer isolation (`models/` independence, diagnostic isolation) and backlog/schema parity.

## Related documentation

- [export-contract.md](export-contract.md)
- [harvesting.md](harvesting.md)
- [quality.md](quality.md)
- [development.md](development.md)
