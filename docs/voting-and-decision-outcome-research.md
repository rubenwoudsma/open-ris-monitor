# Voting and decision outcome research

This note records the post-live feasibility review for adding voting or decision-outcome insight to Open RIS Monitor.

## Verdict

Full voting insight is not safe to implement from the currently documented GemeenteOplossingen Open Raadsinformatie API contract.

The current API documentation exposes useful public metadata for documents, meetings, meeting items and council organisation data. It does not document explicit endpoints for votes, voting results, per-person voting records, party voting records, motions, amendments, toezeggingen or formal decision outcomes.

Recommended classification: **research issue, not implementation issue**.

## API surface inspected

The documented API route groups inspected were:

```text
/attachments
/dmus
/documents
/events
/groups
/meetings
/meetingitems
/persons
/positions
/roles
```

The relevant documented relation routes inspected were:

```text
/events/{eventId}/attachments
/dmus/{dmuId}/meetings
/meetings/{meetingId}/documents
/meetingitems/{meetingItemId}/documents
/meetings/{meetingId}/meetingitems
/documents/{documentId}/persons
/groups/{groupId}/persons
/roles/{roleId}/persons
/persons/{personId}/positions
/roles/{roleId}/positions
```

## Data that is available

Open RIS Monitor can safely use machine-readable metadata that the API already exposes or that the current pipeline already normalizes:

- document metadata, including title, filename, document type label, description, confidentiality marker and file size;
- meeting metadata, including date, time, decision-making unit and location;
- agenda item metadata, including number, title, description, sort order and location;
- document-to-meeting links;
- document-to-agenda-item links;
- organisation metadata, including groups, persons, roles, positions and group memberships.

This supports navigation and context, not vote reconstruction.

## Data that is missing

The currently documented API contract does not expose:

- vote records;
- vote result objects;
- per-person voting behavior;
- per-party voting behavior;
- explicit motion objects;
- explicit amendment objects;
- explicit toezegging objects;
- structured agenda-item decision outcomes;
- structured meeting-item status values such as accepted, rejected, withdrawn or amended.

## Safe feature options

### Option A, explicit voting data

Not implementable now.

This would require a documented endpoint or source payload that exposes vote objects and their relation to meetings, agenda items, persons or parties. The current documented API surface does not show such a contract.

### Option B, decision and outcome metadata

Not safely implementable as structured outcomes yet.

A limited future feature could show a `Besluitvorming` section on an agenda item only if machine-readable source metadata exposes such fields. The current documented agenda item model contains title, description, number, sort order and location, but no structured decision outcome.

### Option C, document-based inference

Possible only as a cautious document-discovery feature, not as voting insight.

A future feature could add filters or labels for likely decision-related documents based on document type labels or titles, for example `besluit`, `motie`, `amendement` or `stemuitslag`, when such labels appear in public document metadata.

Guardrails:

- do not claim a vote result from a PDF title alone;
- do not infer per-person or per-party voting behavior;
- do not add OCR or PDF text extraction as part of this project direction;
- use language such as `mogelijk besluitdocument` only when the signal is title-based or type-label-based.

### Option D, out of scope for now

Recommended for MVP 1.2 and near-term post-live work.

Open RIS Monitor should keep the current document-first, static architecture and open a research issue to verify whether the live source API has any undocumented vote or decision fields for Huizen.


## Recommendation

Do not add a frontend voting tab yet. If this becomes a feature, start with a small research PR that samples live API responses and records whether any machine-readable outcome fields exist. Only implement a user-facing feature when the source data can support the claim.

## Post-research implementation update (v2.0 – v2.1)

Subsequent live API probing (`M4` / `v2.0.0` and `v2.1.1`) confirmed every finding in this note and implemented **Option C** within strict provenance guardrails:

- `/documents/{documentId}/persons` on Huizen's GemeenteOplossingen v2 API returns the unscoped global 99-person council directory rather than document authors; `detect_unscoped_person_subcollection()` blocks that leak automatically.
- No structured `/votes` or agenda-level decision fields exist in the API. In Huizen's dataset (`17,759` public documents), the griffie stamps `INGETROKKEN` (`37`) or `AANGEHOUDEN` (`1`) in titles when motions are withdrawn/held before voting, while publishing the actual roll-call vote outcome (`Aangenomen` / `Verworpen`) inside signed *Besluitblad* PDFs (`395` motions/amendments).
- The viewer therefore surfaces explicit provenance labels (`Status uit titel` when stamped in the official title, `Met besluitblad · uitslag in PDF` when a signed *besluitblad* is attached without a title outcome stamp, and `Partij vermeld in titel` / `Indiener vermeld in titel` for named submitters) without ever claiming per-party or per-person voting tallies.
