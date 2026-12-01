# Connectors

This document describes the source connector boundary for Open RIS Monitor, the production **GemeenteOplossingen** v2 implementation, known vendor API quirks, and how to add a connector for another RIS vendor.

## Supported connectors

| Vendor | Connector key | Module | Status |
|---|---|---|---|
| GemeenteOplossingen | `gemeenteoplossingen` | `src/open_ris_monitor/connectors/gemeenteoplossingen.py` | Production-proven on Gemeente Huizen; reusable across GemeenteOplossingen v2 municipalities. |
| Other RIS vendors (e.g. iBabs, NotuBiz) | not yet implemented | `src/open_ris_monitor/connectors/` | Requires a vendor connector + normalizer mapping into the existing canonical entities. |

Connectors are instantiated through `src/open_ris_monitor/connectors/factory.py` based on `source_system.connector` in `config/municipalities/<slug>.yml`.

## Connector responsibilities

A connector retrieves raw public records from an upstream RIS API and enforces transport safety. It does **not** define the public JSONL schema (which belongs to `models/`, `normalizers/`, and `exporters/`).

Responsibilities:

- validate HTTP status (`< 400`), JSON `Content-Type`, and expected response envelopes (`result.<collection>` or `result.model`);
- paginate deterministically with `limit` and `offset`, verifying `totalCount` completeness so truncated pages never pass silently;
- retry transient upstream failures (`408`, `429` with `Retry-After`, `500`, `502`, `503`, `504`, network timeouts) with bounded exponential back-off;
- restrict redirects to the configured host or explicit `allowed_redirect_hosts`, stripping credentials/tokens from error diagnostics;
- support bounded `latest`, date-windowed (`meeting_date_from`..`meeting_date_to`), `organization`, and full `backfill` access patterns.

## GemeenteOplossingen v2 routes used

```text
GET /documents?limit={limit}&offset={offset}
GET /documents/{documentId}
GET /documents/{documentId}/download
GET /meetings?limit={limit}&offset={offset}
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

Diagnostic and discovery tools (`diagnostics/` and `analysis/gemeenteoplossingen_discovery.py`) can also inspect `/dmus`, `/events`, and `/meetingsessions`.

## Known GemeenteOplossingen API quirks & built-in guards

Real-world production operation against GemeenteOplossingen surfaced several vendor quirks that Open RIS Monitor handles defensively out-of-the-box:

1. **Unscoped `/documents/{documentId}/persons` leak (`detect_unscoped_person_subcollection`)**:
   On GemeenteOplossingen v2, requesting `/documents/{id}/persons` can return the entire municipal `/persons` directory (~99 people) regardless of document ID. Open RIS Monitor detects when a document person sub-collection mirrors the global directory and refuses to treat it as author/submitter attribution, falling back to explicit title provenance (`Partij vermeld in titel` / `Indiener vermeld in titel`).
2. **HTTP 500 on large `/groups` pages or specific group subroutes**:
   Some GemeenteOplossingen instances fail with HTTP 500 at larger batch sizes on `/groups` or on specific legacy `/groups/{id}/persons` IDs. Organization harvesting gracefully falls back to smaller page slices and records non-fatal subroute warnings without aborting the entire organisation refresh.
3. **Documents attached to agenda items but absent from recent `/documents` slices**:
   `pipeline/public_relations.py` reconciles meeting and agenda-item attachments back into `documents.jsonl` (fetching document metadata where needed) so relation tables never contain dangling document IDs.
4. **Resource-level 404 on individual legacy/future meetings**:
   Treated as source variation when `/meetings` collection health is confirmed, whereas collection-level `403`/`404` or HTML challenge pages (`html_response`) fail closed immediately.
5. **Signed *Besluitblad* PDFs without outcome stamps in title**:
   GemeenteOplossingen v2 exposes no structured `/votes` or `/decisions` endpoint (see [voting-and-decision-outcome-research.md](voting-and-decision-outcome-research.md)). Many municipalities publish the vote tally only inside a scanned/signed *Besluitblad* PDF while only stamping `INGETROKKEN` in titles when withdrawn before voting. The pipeline preserves this distinction honestly (`Status uit titel` vs. `Met besluitblad · uitslag in PDF`).

## Adding another RIS vendor

To support a non-GemeenteOplossingen vendor while keeping the static viewer and public export contract unchanged:

1. Add a new connector module in `src/open_ris_monitor/connectors/<vendor>.py` and register its key in `connectors/factory.py`.
2. Implement `preflight()`, `fetch_latest_documents()`, `fetch_all_documents()`, `build_document_download_url()`, and optional relation/organisation fetchers.
3. Add vendor-to-canonical normalizers under `src/open_ris_monitor/normalizers/` mapping into `Document`, `Meeting`, `MeetingItem`, `Relation`, and optional `Organization*` models.
4. Validate output with `python -m open_ris_monitor.exporters.validate_exports` — the TypeScript viewer under `site/` consumes only the vendor-neutral `data/public/` contract and requires zero vendor-specific frontend changes.

## Related documentation

- [adding-a-municipality.md](adding-a-municipality.md)
- [architecture.md](architecture.md)
- [data-model.md](data-model.md)
- [harvesting.md](harvesting.md)
- [export-contract.md](export-contract.md)
