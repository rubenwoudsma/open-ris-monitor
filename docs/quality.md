# Quality

Open RIS Monitor publishes a compact, inspectable quality layer alongside the public dataset. Its purpose is to make dataset freshness, yearly linkage completeness, metadata coverage, provenance-labeled attribution, and referential consistency transparent to citizens, maintainers, and downstream data users.

## Public quality outputs

Quality files are written under `data/public/quality/`:

```text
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

Regenerate all quality reports and progressive shards locally via:

```bash
python -m open_ris_monitor.analysis.generate_public_reports \
  --public-dir data/public
```

## Dimensions shown in `Datakwaliteit`

The viewer's `Datakwaliteit` section combines `quality/dashboard.json`, `latest.json`, and `harvest_runs.jsonl` into six CSS-only visual dimensions plus drill-down tables:

1. **Dataset freshness (`Actueel` / `Veroudert` / `Verouderd`)**: computed dynamically in the browser from `latest.generated_at` (`0–2` days fresh, `3–14` days aging, `>14` days stale) so cached reports never claim a stale site is fresh.
2. **Yearly linkage coverage (`Koppelingsdekking per jaar (%)`)**: percentage of published documents per year linked to at least one public meeting or agenda item. Note: in municipalities that publish *College B&W* decisions (`Collegebesluit`) without public B&W meetings in earlier years, unlinked executive documents naturally lower pre-2023 overall linkage percentages even when council and committee documents are ~96%–100% linked.
3. **Metadata completeness (`Metadata-volledigheid (%)`)**: share of documents with a specific normalized document type (not `Overig`), known file size, held meetings with agenda items, and valid relational references (`100%` referential integrity).
4. **Meetings by governing-body layer (`Vergaderingen per bestuurslaag`)**: distribution across `Gemeenteraad`, `Commissies`, `College B&W`, and `Overig`.
5. **Documents by year & normalized document types**: volume distribution across publication years and top canonical document categories.
6. **File-size buckets, findings tables, and run log**:
   - **`unlinked_documents.json`**: newest-first bounded sample of documents without a public meeting or agenda link (such as standalone *Collegebesluiten*, *Raadsinformatiebrieven*, or upcoming items).
   - **`meetings_without_documents.json`**: meetings with zero attached documents (typically future placeholder sessions or cancelled meetings).
   - **`harvest_runs.jsonl`**: chronological pipeline execution history showing run timestamps, profiles, status, and counts.

## Provenance-labeled political attribution (`political_attribution.json`)

`political_attribution.json` enriches `Motie`, `Amendement`, `Schriftelijke vragen`, and `Beantwoording vragen` documents without scraping PDF text or inventing unsupported metadata:

- **Explicit provenance badges**: distinguishes `Status uit titel` (`Aangenomen`, `Verworpen`, `Ingetrokken`, `Aangehouden`), `Partij vermeld in titel`, and `Indiener vermeld in titel` from API-backed relations (`Uit RIS API`).
- **Signed decision sheets (`Besluitblad`)**: when a GemeenteOplossingen municipality attaches a signed *Besluitblad* PDF without stamping `AANGENOMEN`/`VERWORPEN` into the document title, the viewer surfaces `Met besluitblad · uitslag in PDF` rather than guessing the vote outcome.
- **Council Q&A pairing**: matches written council questions (`question`) to written college answer letters (`answer`) via agenda dossier links, reference numbers, or party + date-window + topic stems (`Beantwoord` / `Open beantwoording →`).
- **Upstream leak guard**: `detect_unscoped_person_subcollection()` verifies `/documents/{id}/persons` responses and rejects unscoped full-directory leaks (observed on GemeenteOplossingen v2).

## Publication integrity guards (fail-closed)

Staged harvests (`data/.harvest-staging`) are rejected before touching `data/public/` when:

- upstream preflight fails or returns HTML / non-JSON / zero documents;
- declared pagination `totalCount` is incomplete;
- incremental profiles (`public`, `relations_window`, `organization`) lose any existing canonical identity;
- monthly `backfill` exceeds the retraction budget (`max_retracted_identities=10`, `<= 5%`), or manual shrink lacks `allow_output_shrink=true` (accepted routine retractions are logged in `quality/retractions.jsonl`);
- any `is_confidential: true` record or `.pdf` file appears in public output;
- JSON Schema or referential integrity checks fail in `validate_exports`.

## Related documentation

- [harvesting.md](harvesting.md)
- [export-contract.md](export-contract.md)
- [voting-and-decision-outcome-research.md](voting-and-decision-outcome-research.md)
- [validatie-ci.md](validatie-ci.md)
