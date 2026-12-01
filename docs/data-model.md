# Data model

Open RIS Monitor uses a canonical data model between vendor-specific RIS APIs and public JSONL/JSON exports. The model is document-first because citizens, council members, and journalists typically look for concrete documents first and then inspect the surrounding meeting, agenda dossier, lineage, and council organisation context.

## Implemented canonical entities

| Entity | Public export | Purpose |
|---|---|---|
| `Municipality` | `latest.json` (from config) | Identifies the local municipality (`id`, `slug`, `name`, optional `council_terms`). |
| `SourceSystem` | `latest.json` (from config) | Describes the RIS vendor, connector, and API base URL. |
| `Document` | `documents.jsonl` (+ `documents_recent.jsonl` / `documents_archive.jsonl`) | Canonical public document metadata and normalized document type. |
| `DocumentVersion` | `document_versions.jsonl` | Optional SHA-256 and metadata version history without storing PDFs. |
| `HarvestRun` | `harvest_runs.jsonl` | Operational run history, status, timestamps, and counts. |
| `Meeting` | `meetings.jsonl` | Council (`raad`), committee (`commissie`), or executive (`college`) meeting context. |
| `MeetingItem` | `meeting_items.jsonl` | Numbered agenda items and structural section headings (`is_heading`). |
| `Relation` (meeting-doc) | `meeting_documents.jsonl` | Direct attachment link between a meeting and a document. |
| `Relation` (item-doc) | `meeting_item_documents.jsonl` | Agenda-level attachment link between a meeting item and a document. |
| `OrganizationGroup` | `organization_groups.jsonl` | Council groups (`fractie`, `commissie`, `orgaan`, `other`). |
| `OrganizationPerson` | `organization_persons.jsonl` | Public council actors (council members, committee members, wethouders, chair, griffie). |
| `OrganizationRole` | `organization_roles.jsonl` | Roles mapped to conservative categories (`raadslid`, `fractievoorzitter`, `wethouder`, `burgemeester`, `commissielid`, `griffie`, `overig`). |
| `OrganizationPosition` | `organization_positions.jsonl` | Time-bounded person-to-role appointments (`start_date`, `end_date`, `active`). |
| `OrganizationGroupMembership` | `organization_group_memberships.jsonl` | Grounded person-to-group memberships from `/groups/{groupId}/persons`. |
| `PoliticalAttributionReport` | `quality/political_attribution.json` | Provenance-labeled title outcomes, party/person mentions, and Q&A metadata for motions, amendments, questions, and college answers. |
| `QualityIssue` | `quality/issues.jsonl` | Dataset quality, completeness, or consistency signals. |

Full-text PDF extraction, OCR, individual roll-call vote scraping from PDFs, and push notifications remain intentionally out of scope.

## Entity relationship overview

This conceptual diagram shows how the static files relate in memory inside the pipeline and browser viewer (Open RIS Monitor has no runtime database):

```mermaid
erDiagram
  MUNICIPALITY ||--o{ SOURCE_SYSTEM : uses
  SOURCE_SYSTEM ||--o{ DOCUMENT : provides
  SOURCE_SYSTEM ||--o{ MEETING : provides
  MEETING ||--o{ MEETING_ITEM : contains
  MEETING ||--o{ MEETING_DOCUMENT_RELATION : links
  MEETING_ITEM ||--o{ MEETING_ITEM_DOCUMENT_RELATION : links
  DOCUMENT ||--o{ MEETING_DOCUMENT_RELATION : referenced_by
  DOCUMENT ||--o{ MEETING_ITEM_DOCUMENT_RELATION : referenced_by
  DOCUMENT ||--o{ DOCUMENT_VERSION : has
  DOCUMENT ||--o| POLITICAL_ATTRIBUTION_ITEM : annotated_by
  ORGANIZATION_GROUP ||--o{ ORGANIZATION_GROUP_MEMBERSHIP : includes
  ORGANIZATION_PERSON ||--o{ ORGANIZATION_GROUP_MEMBERSHIP : belongs_to
  ORGANIZATION_PERSON ||--o{ ORGANIZATION_POSITION : holds
  ORGANIZATION_ROLE ||--o{ ORGANIZATION_POSITION : defines
  HARVEST_RUN ||--o{ QUALITY_ISSUE : records
```

## Identifier policy

Canonical identifiers are deterministic and scoped by municipality slug so vendor integer IDs never collide across forks:

```text
{municipality_slug}-{resource_type}-{source_id}
```

Examples:

```text
huizen-document-25892
huizen-meeting-12345
huizen-meeting-item-67890
huizen-group-14
huizen-person-82
```

Raw vendor identifiers are always preserved alongside canonical IDs (`source_id`, and `source_object_id` where exposed).

## Document (`documents.jsonl`)

Validated by [`schemas/document.schema.json`](../schemas/document.schema.json).

Typical public projection:

```json
{
  "schema_version": "1.0.0",
  "id": "huizen-document-25892",
  "source_id": "25892",
  "source_object_id": "43243",
  "municipality_id": "gm0406",
  "source_system_id": "huizen-gemeenteoplossingen",
  "title": "Raadsvoorstel Vaststelling bestemmingsplan ...",
  "description": "Raadsvoorstel Vaststelling bestemmingsplan ...",
  "document_type": "Raadsvoorstel",
  "normalized_document_type": "proposal",
  "normalized_document_type_label": "Raadsvoorstel",
  "type_source": "documentTypeLabel",
  "filename": "raadsvoorstel.pdf",
  "mime_type": "application/pdf",
  "size_bytes": 62118,
  "publication_date": "2026-05-19T00:00:00+02:00",
  "url": "https://ris.gemeenteraadhuizen.nl/api/v2/documents/25892/download",
  "is_confidential": false,
  "is_tabsign_document": false
}
```

### GemeenteOplossingen document field mapping

| Source field | Canonical / public field | Notes |
|---|---|---|
| `id` | `source_id` | Vendor document ID. |
| `objectId` | `source_object_id` | Secondary vendor object ID when present. |
| `description` / `title` / `fileName` | `title`, `description` | Cleaned display label. |
| `documentTypeLabel` | `document_type`, `normalized_document_type`, `normalized_document_type_label` | Normalized in `normalizers/document_types.py` with conservative title/filename fallbacks when `"Overig"`. |
| `fileName` | `filename` | Original filename. |
| `fileSize` | `size_bytes` | Reported file size in bytes. |
| `publicationDate` | `publication_date` | ISO-8601 date/timestamp (`Europe/Amsterdam` aware when provided). |
| `confidential` | `is_confidential` | Records with `is_confidential: true` are filtered out of all public exports. |

## Meeting (`meetings.jsonl`)

Validated by [`schemas/meeting.schema.json`](../schemas/meeting.schema.json).

Includes `id`, `source_id`, `municipality_id`, `source_system_id`, `title`, `date` / `start_date`, `dmu_id`, `dmu_name`, `body_kind` (`raad`, `commissie`, `college`, or `overig`), `location`, `status`, and absolute `url`.

## MeetingItem (`meeting_items.jsonl`)

Validated by [`schemas/agenda_item.schema.json`](../schemas/agenda_item.schema.json).

Includes `id`, `source_id`, `meeting_id`, `meeting_source_id`, `number` (for example `"7"` or `"3.1.4"`), `sequence` / `sort_order` for natural agenda ordering, `is_heading` for structural section headers, `title`, and `description`.

## Relations (`meeting_documents.jsonl`, `meeting_item_documents.jsonl`)

Validated by [`schemas/relation.schema.json`](../schemas/relation.schema.json).

Each relation record carries `id`, `relation_type`, `source_id` / `target_id` (canonical IDs), and raw vendor IDs (`meeting_id`, `meeting_item_id`, `document_id`, `document_object_id`) so both canonical and vendor-level joins remain unambiguous.

## Council organisation (`organization_*.jsonl`)

Validated by `schemas/organization_*.schema.json`:

- `organization_groups.jsonl`: public groups from `/groups`, normalized into `fractie`, `commissie`, `orgaan`, or `other`.
- `organization_persons.jsonl`: public actor names, active flag, and public email (nested internal `user` / `usermanagementId` fields from GemeenteOplossingen are stripped).
- `organization_roles.jsonl`: public roles with conservative `role_category` grouping (`raadslid`, `fractievoorzitter`, `wethouder`, `burgemeester`, `commissielid`, `griffie`, `overig`).
- `organization_positions.jsonl`: person-to-role appointments with `start_date`, `end_date`, and `active`.
- `organization_group_memberships.jsonl`: explicit person-to-group links from `/groups/{groupId}/persons` (never guessed from surnames or role strings).

## Political attribution (`quality/political_attribution.json`)

Validated by [`schemas/political_attribution.schema.json`](../schemas/political_attribution.schema.json).

Generated conservatively from official titles and guarded API subroutes for four political instrument kinds (`motion`, `amendment`, `question`, `answer`), recording:

- `outcome` (`aangenomen`, `verworpen`, `ingetrokken`, `aangehouden`, or `null`) and `outcome_provenance` (`title_explicit` or `api_relation`);
- `group_ids` / `group_names` and `party_provenance` (matching `organization_groups.jsonl` fractions dynamically for the active municipality);
- `person_ids` / `person_names` and `person_provenance` (requiring unambiguous surname or full-name matches against `organization_persons.jsonl`).

## Related documentation

- [export-contract.md](export-contract.md)
- [harvesting.md](harvesting.md)
- [quality.md](quality.md)
