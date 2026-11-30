import type {
  AgendaItemRecord,
  DashboardExport,
  DocumentRecord,
  DocumentVersionRecord,
  LatestExport,
  MeetingRecord,
  OrganizationGroupMembershipRecord,
  OrganizationGroupRecord,
  OrganizationPersonRecord,
  OrganizationPositionRecord,
  OrganizationRoleRecord,
  PoliticalAttributionReport,
  PublicDataSet,
  RelationRecord,
} from "./types.js";
import {
  loadJson,
  loadJsonl,
  loadOptionalJson,
  loadOptionalJsonl,
  withVersionParam,
} from "./jsonl.js";

export const DATA_BASE = "../data/public";

export { withVersionParam };

export function datasetVersionToken(latest: LatestExport | null | undefined): string {
  return String(latest?.harvest_run_id || latest?.generated_at || "").trim();
}

function mergeUniqueDocuments(primary: DocumentRecord[], secondary: DocumentRecord[]): DocumentRecord[] {
  if (secondary.length === 0) return primary;
  const seen = new Set<string>();
  const merged: DocumentRecord[] = [];
  for (const record of primary) {
    const key = String(record.id || record.source_id || "");
    if (key) seen.add(key);
    merged.push(record);
  }
  for (const record of secondary) {
    const key = String(record.id || record.source_id || "");
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    merged.push(record);
  }
  return merged;
}

export async function loadPublicData(basePath = DATA_BASE): Promise<PublicDataSet> {
  const latest = await loadJson<LatestExport>(`${basePath}/latest.json`, "no-cache");
  const v = datasetVersionToken(latest);

  const [
    dashboard,
    politicalAttribution,
    documents,
    documentVersions,
    meetings,
    agendaItems,
    meetingDocumentRelations,
    meetingItemDocumentRelations,
    organizationGroups,
    organizationPersons,
    organizationRoles,
    organizationPositions,
    organizationGroupMemberships,
  ] = await Promise.all([
    loadOptionalJson<DashboardExport>(withVersionParam(`${basePath}/quality/dashboard.json`, v)),
    loadOptionalJson<PoliticalAttributionReport>(
      withVersionParam(`${basePath}/quality/political_attribution.json`, v),
    ),
    loadJsonl<DocumentRecord>(withVersionParam(`${basePath}/documents.jsonl`, v)),
    loadOptionalJsonl<DocumentVersionRecord>(withVersionParam(`${basePath}/document_versions.jsonl`, v)),
    loadOptionalJsonl<MeetingRecord>(withVersionParam(`${basePath}/meetings.jsonl`, v)),
    loadOptionalJsonl<AgendaItemRecord>(withVersionParam(`${basePath}/meeting_items.jsonl`, v)),
    loadOptionalJsonl<RelationRecord>(withVersionParam(`${basePath}/meeting_documents.jsonl`, v)),
    loadOptionalJsonl<RelationRecord>(withVersionParam(`${basePath}/meeting_item_documents.jsonl`, v)),
    loadOptionalJsonl<OrganizationGroupRecord>(withVersionParam(`${basePath}/organization_groups.jsonl`, v)),
    loadOptionalJsonl<OrganizationPersonRecord>(withVersionParam(`${basePath}/organization_persons.jsonl`, v)),
    loadOptionalJsonl<OrganizationRoleRecord>(withVersionParam(`${basePath}/organization_roles.jsonl`, v)),
    loadOptionalJsonl<OrganizationPositionRecord>(withVersionParam(`${basePath}/organization_positions.jsonl`, v)),
    loadOptionalJsonl<OrganizationGroupMembershipRecord>(
      withVersionParam(`${basePath}/organization_group_memberships.jsonl`, v),
    ),
  ]);

  return {
    latest,
    dashboard,
    politicalAttribution,
    isArchiveHydrating: false,
    documents,
    documentVersions,
    meetings,
    agendaItems,
    meetingDocumentRelations,
    meetingItemDocumentRelations,
    organizationGroups,
    organizationPersons,
    organizationRoles,
    organizationPositions,
    organizationGroupMemberships,
  };
}

export async function loadPublicDataProgressively(
  onInitialData: (initialData: PublicDataSet) => void,
  basePath = DATA_BASE,
): Promise<PublicDataSet> {
  const latest = await loadJson<LatestExport>(`${basePath}/latest.json`, "no-cache");
  const v = datasetVersionToken(latest);
  const recentShardRel = latest.outputs?.documents_recent;
  const archiveShardRel = latest.outputs?.documents_archive;
  const archiveVersion = String(latest.documents_archive_hash || v).trim();

  if (!recentShardRel) {
    const full = await loadPublicData(basePath);
    onInitialData(full);
    return full;
  }

  // Stage 1: Fast first paint with recent documents + meetings + organisation + dashboard (~85% smaller payload)
  const [
    dashboard,
    politicalAttribution,
    recentDocuments,
    meetings,
    meetingDocumentRelations,
    organizationGroups,
    organizationPersons,
    organizationRoles,
    organizationPositions,
    organizationGroupMemberships,
  ] = await Promise.all([
    loadOptionalJson<DashboardExport>(withVersionParam(`${basePath}/quality/dashboard.json`, v)),
    loadOptionalJson<PoliticalAttributionReport>(
      withVersionParam(`${basePath}/quality/political_attribution.json`, v),
    ),
    loadJsonl<DocumentRecord>(withVersionParam(`${basePath}/${recentShardRel}`, v)),
    loadOptionalJsonl<MeetingRecord>(withVersionParam(`${basePath}/meetings.jsonl`, v)),
    loadOptionalJsonl<RelationRecord>(withVersionParam(`${basePath}/meeting_documents.jsonl`, v)),
    loadOptionalJsonl<OrganizationGroupRecord>(withVersionParam(`${basePath}/organization_groups.jsonl`, v)),
    loadOptionalJsonl<OrganizationPersonRecord>(withVersionParam(`${basePath}/organization_persons.jsonl`, v)),
    loadOptionalJsonl<OrganizationRoleRecord>(withVersionParam(`${basePath}/organization_roles.jsonl`, v)),
    loadOptionalJsonl<OrganizationPositionRecord>(withVersionParam(`${basePath}/organization_positions.jsonl`, v)),
    loadOptionalJsonl<OrganizationGroupMembershipRecord>(
      withVersionParam(`${basePath}/organization_group_memberships.jsonl`, v),
    ),
  ]);

  const initialData: PublicDataSet = {
    latest,
    dashboard,
    politicalAttribution,
    isArchiveHydrating: true,
    documents: recentDocuments,
    documentVersions: [],
    meetings,
    agendaItems: [],
    meetingDocumentRelations,
    meetingItemDocumentRelations: [],
    organizationGroups,
    organizationPersons,
    organizationRoles,
    organizationPositions,
    organizationGroupMemberships,
  };
  onInitialData(initialData);

  // Yield a macrotask so the browser paints Stage 1 before hydrating archive shards
  await new Promise<void>((resolve) => setTimeout(resolve, 0));

  // Stage 2: Non-blocking background hydration of historical archive & agenda-item relations
  const [archiveDocuments, documentVersions, agendaItems, meetingItemDocumentRelations] = await Promise.all([
    archiveShardRel
      ? loadOptionalJsonl<DocumentRecord>(withVersionParam(`${basePath}/${archiveShardRel}`, archiveVersion))
      : Promise.resolve([] as DocumentRecord[]),
    loadOptionalJsonl<DocumentVersionRecord>(withVersionParam(`${basePath}/document_versions.jsonl`, v)),
    loadOptionalJsonl<AgendaItemRecord>(withVersionParam(`${basePath}/meeting_items.jsonl`, v)),
    loadOptionalJsonl<RelationRecord>(withVersionParam(`${basePath}/meeting_item_documents.jsonl`, v)),
  ]);

  return {
    ...initialData,
    isArchiveHydrating: false,
    documents: mergeUniqueDocuments(recentDocuments, archiveDocuments),
    documentVersions,
    agendaItems,
    meetingItemDocumentRelations,
  };
}
