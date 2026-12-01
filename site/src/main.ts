import {
  buildAttributionIndex,
  classifyInstrumentKind,
  outcomeLabel,
  personLookupKeys,
  provenanceBadgeText,
  type AttributionIndex,
  type QuestionAnswerStatus,
} from "./data/attribution.js";
import {
  bodyKindLabel,
  buildDocumentLineage,
  buildSubjectIndex,
  compareAgendaItems,
  getMeetingBodyKind,
  isAgendaHeading,
  type LineageStep,
  type SubjectIndex,
} from "./data/lineage.js";
import { parseJsonl } from "./data/jsonl.js";
import {
  DATA_BASE,
  datasetVersionToken,
  loadPublicDataProgressively,
  withVersionParam,
} from "./data/loaders.js";
import { buildRelationIndexes, getDocumentIdentifiers, getRecordId } from "./data/relations.js";
import type {
  AgendaItemRecord,
  DashboardDocumentTypeCount,
  DashboardSizeBucketCount,
  DashboardYearCount,
  DocumentRecord,
  DocumentVersionRecord,
  MeetingRecord,
  OrganizationGroupMembershipRecord,
  OrganizationGroupRecord,
  OrganizationPersonRecord,
  OrganizationPositionRecord,
  OrganizationRoleRecord,
  PoliticalAttributionItem,
  PublicDataSet,
  RelationIndexes,
  UnknownRecord,
} from "./data/types.js";
import { formatBytes, formatDate, formatDateTime, pick, safeUrl, text, timestamp } from "./ui/format.js";
import {
  type ActiveViewName,
  type CouncilTermDefinition,
  buildHashRoute,
  extractIsoYear,
  foldDiacritics,
  formatOverviewTitle,
  matchesPeriodOrYear,
  matchesSearchTokens,
  parseHashRoute,
  periodOrYearLabel,
  resolveCouncilTerms,
  tokenizeQuery,
} from "./ui/search.js";

interface ViewerState {
  data: PublicDataSet | null;
  indexes: RelationIndexes | null;
  subjectIndex: SubjectIndex | null;
  attributionIndex: AttributionIndex | null;
  filteredDocuments: DocumentRecord[];
  selectedDocumentId: string | null;
  selectedMeetingId: string | null;
  documentYearFilter: string;
  documentOrganFilter: string;
  documentPartyFilter: string;
  documentOutcomeFilter: string;
  documentPersonFilter: string;
  documentPersonLabel: string;
  currentPage: number;
  pageSize: number;
  sortMode: string;
  overviewQuery: string;
  overviewScope: "raad-commissie" | "all";
  meetingQuery: string;
  meetingScopeFilter: "raad-commissie" | "all" | "raad" | "commissie" | "college";
  meetingYearFilter: string;
  meetingDmuFilter: string;
  meetingSortMode: "date-desc" | "date-asc";
  meetingDateFilter: "all" | "past" | "future";
  meetingCurrentPage: number;
  meetingPageSize: number;
  organizationRoleFilter: string;
  organizationStatusFilter: "active" | "inactive" | "all";
  organizationGroupFilter: string;
  organizationGroupTypeFilter: string;
  showFilenameColumn: boolean;
  findingTablesLoadedVersion: string;
  activeView: ActiveViewName;
}

interface DerivedCaches {
  documentRelationLabelsByKey: Map<string, string[]>;
  documentSearchBlobByKey: Map<string, string>;
  meetingSearchBlobById: Map<string, string>;
  filteredMeetingsByKey: Map<string, MeetingRecord[]>;
  personGroupsByPersonId: Map<string, string[]>;
  personGroupIdsByPersonId: Map<string, string[]>;
}

type RequiredElements = {
  statusMessage: HTMLElement;
  municipality: HTMLElement;
  documentsSeen: HTMLElement;
  documentsNormalized: HTMLElement;
  generatedAt: HTMLElement;
  municipalityCopy: HTMLElement;
  generatedAtCopy: HTMLElement;
  meetingsCount: HTMLElement;
  agendaItemsCount: HTMLElement;
  linkedDocumentsCount: HTMLElement;
  organizationPositionsCount: HTMLElement;
  dataQualityNotice: HTMLElement;
  overviewView: HTMLElement;
  dashboardView: HTMLElement;
  documentsView: HTMLElement;
  meetingsView: HTMLElement;
  organizationView: HTMLElement;
  navOverview: HTMLAnchorElement;
  navDashboard: HTMLAnchorElement;
  navDocuments: HTMLAnchorElement;
  navMeetings: HTMLAnchorElement;
  navOrganization: HTMLAnchorElement;
  overviewSearchInput: HTMLInputElement;
  overviewScopeSelect: HTMLSelectElement;
  overviewScopePill: HTMLElement;
  overviewSearchResults: HTMLElement;
  overviewMeetingsList: HTMLElement;
  overviewMoreMeetings: HTMLButtonElement;
  overviewProposalsList: HTMLElement;
  overviewMoreProposals: HTMLButtonElement;
  overviewMotionsList: HTMLElement;
  overviewMoreMotions: HTMLButtonElement;
  overviewQuestionsList: HTMLElement;
  overviewMoreQuestions: HTMLButtonElement;
  searchInput: HTMLInputElement;
  typeFilter: HTMLSelectElement;
  yearFilter: HTMLSelectElement;
  toggleDocumentFilters: HTMLButtonElement;
  documentFiltersDrawer: HTMLElement;
  activeDocumentFilters: HTMLElement;
  organFilter: HTMLSelectElement;
  partyFilter: HTMLSelectElement;
  outcomeFilter: HTMLSelectElement;
  sortSelect: HTMLSelectElement;
  pageSizeSelect: HTMLSelectElement;
  crossSearchResults: HTMLElement;
  resultCount: HTMLElement;
  visibleDocumentsCount: HTMLElement;
  tableBody: HTMLElement;
  previousTop: HTMLButtonElement;
  nextTop: HTMLButtonElement;
  pageInfoTop: HTMLElement;
  previousBottom: HTMLButtonElement;
  nextBottom: HTMLButtonElement;
  pageInfoBottom: HTMLElement;
  documentDetail: HTMLElement;
  documentDetailTitle: HTMLElement;
  documentDetailBody: HTMLElement;
  clearDocumentSelection: HTMLButtonElement;
  meetingSearchInput: HTMLInputElement;
  meetingScopeFilter: HTMLSelectElement;
  meetingYearFilter: HTMLSelectElement;
  meetingDmuFilter: HTMLSelectElement;
  toggleMeetingFilters: HTMLButtonElement;
  meetingFiltersDrawer: HTMLElement;
  activeMeetingFilters: HTMLElement;
  meetingSortSelect: HTMLSelectElement;
  meetingDateFilter: HTMLSelectElement;
  meetingPageSizeSelect: HTMLSelectElement;
  visibleMeetingsCount: HTMLElement;
  meetingsResultCount: HTMLElement;
  meetingsTableBody: HTMLElement;
  previousMeetingTop: HTMLButtonElement;
  nextMeetingTop: HTMLButtonElement;
  meetingPageInfoTop: HTMLElement;
  previousMeetingBottom: HTMLButtonElement;
  nextMeetingBottom: HTMLButtonElement;
  meetingPageInfoBottom: HTMLElement;
  meetingDetail: HTMLElement;
  meetingDetailTitle: HTMLElement;
  meetingDetailBody: HTMLElement;
  clearMeetingSelection: HTMLButtonElement;
  organizationSummaryCount: HTMLElement;
  organizationSummaryCards: HTMLElement;
  organizationGroupsList: HTMLElement;
  organizationRoleFilter: HTMLSelectElement;
  organizationStatusFilter: HTMLSelectElement;
  organizationGroupFilter: HTMLSelectElement;
  organizationGroupTypeFilter: HTMLSelectElement;
  organizationPositionsBody: HTMLElement;
  dashboardSummaryCards: HTMLElement;
  dashboardCharts: HTMLElement;
  dashboardFreshness: HTMLElement;
  unlinkedDocumentsBody: HTMLElement;
  meetingsWithoutDocumentsBody: HTMLElement;
  harvestRunsBody: HTMLElement;
  dashboardExplanation: HTMLElement;
};

const state: ViewerState = {
  data: null,
  indexes: null,
  subjectIndex: null,
  attributionIndex: null,
  filteredDocuments: [],
  selectedDocumentId: null,
  selectedMeetingId: null,
  documentYearFilter: "",
  documentOrganFilter: "",
  documentPartyFilter: "",
  documentOutcomeFilter: "",
  documentPersonFilter: "",
  documentPersonLabel: "",
  currentPage: 1,
  pageSize: 50,
  sortMode: "date-desc",
  overviewQuery: "",
  overviewScope: "raad-commissie",
  meetingQuery: "",
  meetingScopeFilter: "raad-commissie",
  meetingYearFilter: "",
  meetingDmuFilter: "",
  meetingSortMode: "date-desc",
  meetingDateFilter: "all",
  meetingCurrentPage: 1,
  meetingPageSize: 25,
  organizationRoleFilter: "",
  organizationStatusFilter: "active",
  organizationGroupFilter: "",
  organizationGroupTypeFilter: "fractie",
  showFilenameColumn: false,
  findingTablesLoadedVersion: "",
  activeView: "documents",
};

const derivedCaches: DerivedCaches = {
  documentRelationLabelsByKey: new Map<string, string[]>(),
  documentSearchBlobByKey: new Map<string, string>(),
  meetingSearchBlobById: new Map<string, string>(),
  filteredMeetingsByKey: new Map<string, MeetingRecord[]>(),
  personGroupsByPersonId: new Map<string, string[]>(),
  personGroupIdsByPersonId: new Map<string, string[]>(),
};

function clearDerivedCaches(): void {
  derivedCaches.documentRelationLabelsByKey.clear();
  derivedCaches.documentSearchBlobByKey.clear();
  derivedCaches.meetingSearchBlobById.clear();
  derivedCaches.filteredMeetingsByKey.clear();
  derivedCaches.personGroupsByPersonId.clear();
  derivedCaches.personGroupIdsByPersonId.clear();
}

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`HTML mist verwacht element: #${id}`);
  return element as T;
}

const elements: RequiredElements = {
  statusMessage: byId("status-message"),
  municipality: byId("municipality"),
  documentsSeen: byId("documents-seen"),
  documentsNormalized: byId("documents-normalized"),
  generatedAt: byId("generated-at"),
  municipalityCopy: byId("municipality-copy"),
  generatedAtCopy: byId("generated-at-copy"),
  meetingsCount: byId("meetings-count"),
  agendaItemsCount: byId("agenda-items-count"),
  linkedDocumentsCount: byId("linked-documents-count"),
  organizationPositionsCount: byId("organization-positions-count"),
  dataQualityNotice: byId("data-quality-notice"),
  overviewView: byId("overview-view"),
  dashboardView: byId("dashboard-view"),
  documentsView: byId("documents-view"),
  meetingsView: byId("meetings-view"),
  organizationView: byId("organization-view"),
  navOverview: byId("nav-overview"),
  navDashboard: byId("nav-dashboard"),
  navDocuments: byId("nav-documents"),
  navMeetings: byId("nav-meetings"),
  navOrganization: byId("nav-organization"),
  overviewSearchInput: byId("overview-search-input"),
  overviewScopeSelect: byId("overview-scope-select"),
  overviewScopePill: byId("overview-scope-pill"),
  overviewSearchResults: byId("overview-search-results"),
  overviewMeetingsList: byId("overview-meetings-list"),
  overviewMoreMeetings: byId("overview-more-meetings"),
  overviewProposalsList: byId("overview-proposals-list"),
  overviewMoreProposals: byId("overview-more-proposals"),
  overviewMotionsList: byId("overview-motions-list"),
  overviewMoreMotions: byId("overview-more-motions"),
  overviewQuestionsList: byId("overview-questions-list"),
  overviewMoreQuestions: byId("overview-more-questions"),
  searchInput: byId("search-input"),
  typeFilter: byId("type-filter"),
  yearFilter: byId("year-filter"),
  toggleDocumentFilters: byId("toggle-document-filters"),
  documentFiltersDrawer: byId("document-filters-drawer"),
  activeDocumentFilters: byId("active-document-filters"),
  organFilter: byId("organ-filter"),
  partyFilter: byId("party-filter"),
  outcomeFilter: byId("outcome-filter"),
  sortSelect: byId("sort-select"),
  pageSizeSelect: byId("page-size-select"),
  crossSearchResults: byId("cross-search-results"),
  resultCount: byId("result-count"),
  visibleDocumentsCount: byId("visible-documents-count"),
  tableBody: byId("documents-table-body"),
  previousTop: byId("previous-page-top"),
  nextTop: byId("next-page-top"),
  pageInfoTop: byId("page-info-top"),
  previousBottom: byId("previous-page-bottom"),
  nextBottom: byId("next-page-bottom"),
  pageInfoBottom: byId("page-info-bottom"),
  documentDetail: byId("document-detail"),
  documentDetailTitle: byId("document-detail-title"),
  documentDetailBody: byId("document-detail-body"),
  clearDocumentSelection: byId("clear-document-selection"),
  meetingSearchInput: byId("meeting-search-input"),
  meetingScopeFilter: byId("meeting-scope-filter"),
  meetingYearFilter: byId("meeting-year-filter"),
  meetingDmuFilter: byId("meeting-dmu-filter"),
  toggleMeetingFilters: byId("toggle-meeting-filters"),
  meetingFiltersDrawer: byId("meeting-filters-drawer"),
  activeMeetingFilters: byId("active-meeting-filters"),
  meetingSortSelect: byId("meeting-sort-select"),
  meetingDateFilter: byId("meeting-date-filter"),
  meetingPageSizeSelect: byId("meeting-page-size-select"),
  visibleMeetingsCount: byId("visible-meetings-count"),
  meetingsResultCount: byId("meetings-result-count"),
  meetingsTableBody: byId("meetings-table-body"),
  previousMeetingTop: byId("previous-meeting-page-top"),
  nextMeetingTop: byId("next-meeting-page-top"),
  meetingPageInfoTop: byId("meeting-page-info-top"),
  previousMeetingBottom: byId("previous-meeting-page-bottom"),
  nextMeetingBottom: byId("next-meeting-page-bottom"),
  meetingPageInfoBottom: byId("meeting-page-info-bottom"),
  meetingDetail: byId("meeting-detail"),
  meetingDetailTitle: byId("meeting-detail-title"),
  meetingDetailBody: byId("meeting-detail-body"),
  clearMeetingSelection: byId("clear-meeting-selection"),
  organizationSummaryCount: byId("organization-summary-count"),
  organizationSummaryCards: byId("organization-summary-cards"),
  organizationGroupsList: byId("organization-groups-list"),
  organizationRoleFilter: byId("organization-role-filter"),
  organizationStatusFilter: byId("organization-status-filter"),
  organizationGroupFilter: byId("organization-group-filter"),
  organizationGroupTypeFilter: byId("organization-group-type-filter"),
  organizationPositionsBody: byId("organization-positions-body"),
  dashboardSummaryCards: byId("dashboard-summary-cards"),
  dashboardCharts: byId("dashboard-charts"),
  dashboardFreshness: byId("dashboard-freshness"),
  unlinkedDocumentsBody: byId("unlinked-documents-body"),
  meetingsWithoutDocumentsBody: byId("meetings-without-documents-body"),
  harvestRunsBody: byId("harvest-runs-body"),
  dashboardExplanation: byId("dashboard-explanation"),
};

function unavailable(reason = "Niet beschikbaar in export"): string {
  return reason;
}

function uniqueValues(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function getDocumentId(documentRecord: DocumentRecord): string {
  return getDocumentIdentifiers(documentRecord)[0] ?? "";
}

function documentIds(documentRecord: DocumentRecord): string[] {
  return uniqueValues(getDocumentIdentifiers(documentRecord));
}

function getDocumentTitle(documentRecord: DocumentRecord): string {
  return pick(documentRecord.title, documentRecord.description, documentRecord.filename) || "Geen titel";
}

function getDocumentCacheKey(documentRecord: DocumentRecord): string {
  return documentIds(documentRecord).join("|") || getDocumentTitle(documentRecord);
}

function getDocumentDate(documentRecord: DocumentRecord): string {
  return pick(
    documentRecord.publication_datetime,
    documentRecord.date_published,
    documentRecord.publication_date,
    documentRecord.document_date,
    documentRecord.date,
    documentRecord.retrieved_at,
  );
}

function getMeetingId(meeting: MeetingRecord): string {
  return getRecordId(meeting) || pick(meeting.id, meeting.source_id, meeting.source_object_id);
}

function getMeetingTitle(meeting: MeetingRecord | undefined): string {
  return pick(meeting?.description, meeting?.title, meeting?.dmu_name) || "Vergadering zonder titel";
}

function getMeetingDate(meeting: MeetingRecord | undefined): string {
  return pick(meeting?.date, meeting?.start_time);
}

function getAgendaItemId(item: AgendaItemRecord): string {
  return getRecordId(item) || pick(item.id, item.meeting_item_id, item.source_id, item.source_object_id);
}

function getAgendaItemTitle(item: AgendaItemRecord | undefined): string {
  const number = pick(item?.number);
  const title = pick(item?.title, item?.description) || "Agendapunt zonder titel";
  return number ? `${number}. ${title}` : title;
}

function getAgendaItemMeetingId(item: AgendaItemRecord | undefined): string {
  return pick(item?.meeting_id, item?.meetingId, item?.session_id, item?.sessionId);
}

function isUnknownType(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return !normalized || normalized === "unknown" || normalized === "onbekend";
}

function pickFromRaw(record: DocumentRecord, ...keys: string[]): string {
  if (!record.raw || typeof record.raw !== "object") return "";
  for (const key of keys) {
    const picked = pick(record.raw[key]);
    if (picked) return picked;
  }
  return "";
}

function pickNestedRaw(record: DocumentRecord, objectKey: string, ...keys: string[]): string {
  const nested = record.raw?.[objectKey];
  if (!nested || typeof nested !== "object") return "";
  const nestedRecord = nested as UnknownRecord;
  for (const key of keys) {
    const picked = pick(nestedRecord[key]);
    if (picked) return picked;
  }
  return "";
}

function getCompactType(documentRecord: DocumentRecord): string {
  const normalized = pick(documentRecord.normalized_document_type, documentRecord.type);
  if (!isUnknownType(normalized)) return normalized;
  return "unknown";
}

function getCompactTypeLabel(documentRecord: DocumentRecord): string {
  const normalizedLabel = pick(documentRecord.normalized_document_type_label);
  if (!isUnknownType(normalizedLabel)) return normalizedLabel;
  const normalizedType = pick(documentRecord.normalized_document_type, documentRecord.type);
  if (!isUnknownType(normalizedType)) return normalizedType;
  return unavailable();
}

function getSourceDocumentType(documentRecord: DocumentRecord): string {
  const sourceType = pick(
    documentRecord.document_type,
    pickFromRaw(documentRecord, "document_type", "documentType", "source_document_type", "sourceDocumentType"),
  );
  const compactType = getCompactType(documentRecord);
  const compactTypeLabel = getCompactTypeLabel(documentRecord);
  let documentTypeLabel = sourceType;
  if (sourceType === compactType || sourceType === compactTypeLabel) {
    documentTypeLabel = sourceType;
  }
  return documentTypeLabel || unavailable("Geen bronmetadata");
}

function getDocumentFilename(documentRecord: DocumentRecord): string {
  return pick(
    documentRecord.filename,
    documentRecord.file_name,
    documentRecord.name,
    documentRecord.display_name,
    documentRecord.original_filename,
    pickFromRaw(documentRecord, "filename", "file_name", "fileName", "name", "displayName", "originalFilename"),
    pickNestedRaw(documentRecord, "file", "filename", "fileName", "name"),
  );
}

function getDocumentSize(documentRecord: DocumentRecord): unknown {
  return [
    documentRecord.file_size_bytes,
    documentRecord.size_bytes,
    documentRecord.file_size,
    documentRecord.filesize,
    documentRecord.size,
    documentRecord.bytes,
    documentRecord.content_length,
    pickFromRaw(documentRecord, "file_size_bytes", "size_bytes", "file_size", "fileSize", "filesize", "size", "bytes", "contentLength"),
    pickNestedRaw(documentRecord, "file", "size", "bytes", "size_bytes", "fileSize"),
  ].find((value) => pick(value));
}

function formatDocumentSize(documentRecord: DocumentRecord): string {
  const formatted = formatBytes(getDocumentSize(documentRecord));
  return formatted === "-" ? unavailable("Geen bestandsgrootte beschikbaar") : formatted;
}

function getDocumentUrl(documentRecord: DocumentRecord): string | null {
  return safeUrl(
    pick(
      documentRecord.download_url,
      documentRecord.source_url,
      documentRecord.url,
      documentRecord.file_url,
      documentRecord.document_url,
      documentRecord.web_url,
      documentRecord.external_url,
      pickFromRaw(documentRecord, "download_url", "downloadUrl", "source_url", "sourceUrl", "url", "fileUrl", "documentUrl", "webUrl"),
      pickNestedRaw(documentRecord, "file", "url", "downloadUrl", "download_url", "href"),
    ),
  );
}

function relatedMeetingIds(documentRecord: DocumentRecord): string[] {
  if (!state.indexes) return [];
  return uniqueValues(documentIds(documentRecord).flatMap((id) => state.indexes?.meetingIdsByDocumentId.get(id) ?? []));
}

function relatedAgendaItemIds(documentRecord: DocumentRecord): string[] {
  if (!state.indexes) return [];
  return uniqueValues(documentIds(documentRecord).flatMap((id) => state.indexes?.agendaItemIdsByDocumentId.get(id) ?? []));
}

function relationLabelsForDocument(documentRecord: DocumentRecord): string[] {
  if (!state.indexes) return [];
  const cacheKey = getDocumentCacheKey(documentRecord);
  const cached = derivedCaches.documentRelationLabelsByKey.get(cacheKey);
  if (cached) return cached;

  const labels: string[] = [];
  for (const meetingId of relatedMeetingIds(documentRecord)) {
    const meeting = state.indexes.meetingsById.get(meetingId);
    labels.push([getMeetingTitle(meeting), formatDate(getMeetingDate(meeting))].filter(Boolean).join(", "));
  }
  for (const itemId of relatedAgendaItemIds(documentRecord)) {
    const item = state.indexes.agendaItemsById.get(itemId);
    labels.push(getAgendaItemTitle(item));
  }
  const uniqueLabels = uniqueValues(labels);
  derivedCaches.documentRelationLabelsByKey.set(cacheKey, uniqueLabels);
  return uniqueLabels;
}

function relatedVersions(documentRecord: DocumentRecord): DocumentVersionRecord[] {
  const ids = new Set(documentIds(documentRecord));
  return (state.data?.documentVersions ?? []).filter((version) => {
    const versionDocumentId = pick(version.document_id, version.source_id);
    return versionDocumentId ? ids.has(versionDocumentId) : false;
  });
}

function agendaItemIdsForMeeting(meetingId: string): string[] {
  if (!state.indexes) return [];
  const ids = uniqueValues(state.indexes.agendaItemIdsByMeetingId.get(meetingId) ?? []);
  return ids.sort((a, b) =>
    compareAgendaItems(state.indexes?.agendaItemsById.get(a), state.indexes?.agendaItemsById.get(b)),
  );
}

function linkedDocumentIdsForMeeting(meetingId: string): string[] {
  if (!state.indexes) return [];
  return uniqueValues(state.indexes.documentIdsByMeetingId.get(meetingId) ?? []);
}

function linkedDocumentIdsForAgendaItem(itemId: string): string[] {
  if (!state.indexes) return [];
  return uniqueValues(state.indexes.documentIdsByAgendaItemId.get(itemId) ?? []);
}

function findDocumentById(documentId: string): DocumentRecord | undefined {
  if (!documentId) return undefined;
  return state.indexes?.documentsById.get(documentId) ?? state.data?.documents.find((documentRecord) => documentIds(documentRecord).includes(documentId));
}

function primaryDocumentHashId(documentRecord: DocumentRecord): string {
  return getDocumentId(documentRecord) || documentIds(documentRecord)[0] || "";
}

function currentDocumentParams(): Record<string, string> {
  return {
    q: elements.searchInput.value.trim(),
    type: elements.typeFilter.value,
    year: state.documentYearFilter,
    organ: state.documentOrganFilter,
    party: state.documentPartyFilter,
    outcome: state.documentOutcomeFilter,
    person: state.documentPersonFilter,
  };
}

function documentHashFor(documentRecord: DocumentRecord): string {
  const documentId = primaryDocumentHashId(documentRecord);
  return buildHashRoute("documents", currentDocumentParams(), documentId);
}

function documentIdFromHash(): string {
  const prefix = "#documents/";
  if (!window.location.hash.startsWith(prefix)) return "";
  const raw = window.location.hash.slice(prefix.length);
  const qIndex = raw.indexOf("?");
  return decodeURIComponent(qIndex >= 0 ? raw.slice(0, qIndex) : raw);
}

function updateHash(nextHash: string): void {
  if (window.location.hash !== nextHash) history.pushState(null, "", nextHash);
}

function replaceHash(nextHash: string): void {
  if (window.location.hash !== nextHash) history.replaceState(null, "", nextHash);
}

function findMeetingById(meetingId: string): MeetingRecord | undefined {
  if (!meetingId) return undefined;
  return state.data?.meetings.find((meeting) => getMeetingId(meeting) === meetingId) ?? state.indexes?.meetingsById.get(meetingId);
}

function createCell(value: string): HTMLTableCellElement {
  const cell = document.createElement("td");
  cell.textContent = value;
  return cell;
}

function appendDefinition(list: HTMLDListElement, label: string, value: string): void {
  const wrapper = document.createElement("div");
  const term = document.createElement("dt");
  const description = document.createElement("dd");
  term.textContent = label;
  description.textContent = value;
  wrapper.append(term, description);
  list.appendChild(wrapper);
}

function createDocumentAction(documentRecord: DocumentRecord, label = "Details", fromMeetingDetail = false): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "secondary-button";
  button.textContent = label;
  button.addEventListener("click", () => {
    if (fromMeetingDetail) {
      focusDocumentFromMeetingDetail(documentRecord);
      return;
    }
    focusDocumentFromDocumentList(documentRecord);
  });
  return button;
}

function ensureDocumentVisible(documentRecord: DocumentRecord): void {
  const documentId = primaryDocumentHashId(documentRecord);
  let index = state.filteredDocuments.findIndex((record) => documentIds(record).includes(documentId));
  if (index < 0) {
    elements.searchInput.value = "";
    elements.typeFilter.value = "";
    state.documentYearFilter = "";
    elements.yearFilter.value = "";
    state.documentOrganFilter = "";
    elements.organFilter.value = "";
    state.documentPartyFilter = "";
    elements.partyFilter.value = "";
    state.documentOutcomeFilter = "";
    elements.outcomeFilter.value = "";
    state.documentPersonFilter = "";
    state.documentPersonLabel = "";
    state.currentPage = 1;
    applyFilters();
    index = state.filteredDocuments.findIndex((record) => documentIds(record).includes(documentId));
  }
  if (index >= 0) state.currentPage = Math.floor(index / state.pageSize) + 1;
}

function focusDocumentFromDocumentList(documentRecord: DocumentRecord): void {
  updateHash(documentHashFor(documentRecord));
  ensureDocumentVisible(documentRecord);
  selectDocument(documentRecord, true);
}

function focusDocumentFromMeetingDetail(documentRecord: DocumentRecord): void {
  setActiveView("documents", false, false);
  updateHash(documentHashFor(documentRecord));
  ensureDocumentVisible(documentRecord);
  selectDocument(documentRecord, true);
}

function createInlineDocumentLinks(documentIdsToRender: string[], emptyLabel: string): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "inline-document-links";
  const documents = uniqueValues(documentIdsToRender)
    .map((id) => findDocumentById(id))
    .filter((record): record is DocumentRecord => Boolean(record));
  if (documents.length === 0) return renderEmptyRelation(emptyLabel);
  for (const documentRecord of documents) {
    const button = createDocumentAction(documentRecord, getDocumentTitle(documentRecord), true);
    button.classList.add("compact-document-link");
    wrapper.appendChild(button);
  }
  return wrapper;
}

function createMeetingDocumentsTable(documentIdsToRender: string[], emptyLabel: string): HTMLElement {
  const documents = uniqueValues(documentIdsToRender)
    .map((id) => findDocumentById(id))
    .filter((record): record is DocumentRecord => Boolean(record));
  if (documents.length === 0) return renderEmptyRelation(emptyLabel);
  const wrapper = document.createElement("div");
  wrapper.className = "table-wrapper compact-detail-table-wrapper";
  const table = document.createElement("table");
  table.className = "compact-detail-table";
  table.innerHTML = "<thead><tr><th>Datum</th><th>Document</th><th>Type</th><th>Actie</th></tr></thead>";
  const body = document.createElement("tbody");
  for (const documentRecord of documents) {
    const row = document.createElement("tr");
    row.appendChild(createCell(formatDate(getDocumentDate(documentRecord))));
    row.appendChild(createCell(getDocumentTitle(documentRecord)));
    row.appendChild(createCell(getCompactTypeLabel(documentRecord)));
    const actionCell = document.createElement("td");
    actionCell.appendChild(createDocumentAction(documentRecord, "Bekijk documentdetails", true));
    row.appendChild(actionCell);
    body.appendChild(row);
  }
  table.appendChild(body);
  wrapper.appendChild(table);
  return wrapper;
}

function createAgendaItemsTable(agendaIds: string[]): HTMLElement {
  if (agendaIds.length === 0) return renderEmptyRelation("Geen agendapunten gevonden in meeting_items.jsonl voor deze vergadering.");
  const wrapper = document.createElement("div");
  wrapper.className = "table-wrapper compact-detail-table-wrapper";
  const table = document.createElement("table");
  table.className = "compact-detail-table agenda-detail-table";
  table.innerHTML = "<thead><tr><th>Agendapunt</th><th>Omschrijving</th><th>Gekoppelde documenten</th></tr></thead>";
  const body = document.createElement("tbody");
  for (const itemId of agendaIds) {
    const item = state.indexes?.agendaItemsById.get(itemId);
    const itemDocumentIds = linkedDocumentIdsForAgendaItem(itemId);
    const headingRow = isAgendaHeading(item);
    const row = document.createElement("tr");
    if (headingRow) row.className = "agenda-heading-row";
    const titleCell = createCell(getAgendaItemTitle(item));
    if (headingRow) {
      const badge = document.createElement("span");
      badge.className = "badge badge--heading";
      badge.textContent = "Sectiekop";
      titleCell.appendChild(document.createTextNode(" "));
      titleCell.appendChild(badge);
    }
    row.appendChild(titleCell);
    row.appendChild(createCell(text(item?.description, headingRow ? "-" : unavailable("Geen omschrijving"))));
    const documentsCell = document.createElement("td");
    documentsCell.appendChild(
      itemDocumentIds.length === 0 && headingRow
        ? createCellSpan("-")
        : createInlineDocumentLinks(itemDocumentIds, "Geen gekoppelde documenten."),
    );
    row.appendChild(documentsCell);
    body.appendChild(row);
  }
  table.appendChild(body);
  wrapper.appendChild(table);
  return wrapper;
}

function createCellSpan(value: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "muted";
  span.textContent = value;
  return span;
}

function getDocumentAttribution(documentRecord: DocumentRecord): PoliticalAttributionItem | undefined {
  if (!state.attributionIndex) return undefined;
  for (const id of documentIds(documentRecord)) {
    const found = state.attributionIndex.byDocumentId.get(id);
    if (found) return found;
  }
  return undefined;
}

function getDocumentQaStatus(documentRecord: DocumentRecord): QuestionAnswerStatus | undefined {
  if (!state.attributionIndex) return undefined;
  for (const id of documentIds(documentRecord)) {
    const found = state.attributionIndex.questionStatusByDocumentId.get(id);
    if (found) return found;
  }
  return undefined;
}

function documentHasBesluitbladWithoutTitleOutcome(documentRecord: DocumentRecord): boolean {
  if (!state.attributionIndex) return false;
  return documentIds(documentRecord).some((id) =>
    state.attributionIndex?.hasBesluitbladByDocumentId.has(id),
  );
}

function createQaStatusBadge(qaStatus: QuestionAnswerStatus | undefined, compact = false): HTMLSpanElement | null {
  if (!qaStatus) return null;
  const badge = document.createElement("span");
  if (qaStatus === "answered") {
    badge.className = "badge badge--qa-answered";
    badge.title = "In het RIS is een bijbehorende schriftelijke beantwoording door het college gevonden.";
    badge.textContent = compact ? "Beantwoord" : "Beantwoord · antwoordbrief gevonden";
    return badge;
  }
  if (qaStatus === "answer_doc") {
    badge.className = "badge badge--qa-answer";
    badge.title = "Dit stuk is de schriftelijke beantwoording door het college.";
    badge.textContent = "Antwoordbrief college";
    return badge;
  }
  badge.className = "badge badge--qa-postponed";
  badge.title = "Tussenbericht of uitstelbrief over de beantwoording.";
  badge.textContent = "Uitstelbericht";
  return badge;
}

function createAttributionBadges(
  attr: PoliticalAttributionItem | undefined,
  detailed = false,
  documentRecord?: DocumentRecord,
): HTMLElement | null {
  const qaStatus = documentRecord ? getDocumentQaStatus(documentRecord) : undefined;
  const showBesluitblad = Boolean(
    !attr?.outcome && documentRecord && documentHasBesluitbladWithoutTitleOutcome(documentRecord),
  );
  const hasOutcome = Boolean(attr?.outcome);
  const hasGroups = (attr?.group_names.length ?? 0) > 0;
  const hasPersons = (attr?.person_names.length ?? 0) > 0;
  if (!hasOutcome && !showBesluitblad && !qaStatus && !hasGroups && !hasPersons) return null;

  const wrapper = document.createElement("div");
  wrapper.className = "attribution-badges";
  if (attr?.outcome) {
    const provText = provenanceBadgeText("outcome", attr.outcome_provenance);
    const badge = document.createElement("span");
    badge.className = `badge badge--outcome-${attr.outcome}`;
    badge.title = `Herkomst: ${provText}`;
    badge.textContent = detailed
      ? `${provText}: ${outcomeLabel(attr.outcome)}`
      : `${outcomeLabel(attr.outcome)} · uit titel`;
    wrapper.appendChild(badge);
  } else if (showBesluitblad) {
    const badge = document.createElement("span");
    badge.className = "badge badge--besluitblad";
    badge.title = "Er is een besluitblad gekoppeld; de stemuitslag staat in de PDF en niet in de documenttitel.";
    badge.textContent = "Met besluitblad · uitslag in PDF";
    wrapper.appendChild(badge);
  }
  const qaBadge = createQaStatusBadge(qaStatus, false);
  if (qaBadge) wrapper.appendChild(qaBadge);
  for (const groupName of attr?.group_names ?? []) {
    const provText = provenanceBadgeText("party", attr?.actor_provenance);
    const badge = document.createElement("span");
    badge.className = "badge badge--party";
    badge.title = `Herkomst: ${provText}`;
    badge.textContent = detailed ? `${provText}: ${groupName}` : groupName;
    wrapper.appendChild(badge);
  }
  for (const pName of attr?.person_names ?? []) {
    const provText = provenanceBadgeText("person", attr?.actor_provenance);
    const badge = document.createElement("span");
    badge.className = "badge badge--person";
    badge.title = `Herkomst: ${provText}`;
    badge.textContent = detailed ? `${provText}: ${pName}` : pName;
    wrapper.appendChild(badge);
  }
  return wrapper;
}

function createDocumentList(documentIdsToRender: string[], emptyLabel: string): HTMLElement {
  const list = document.createElement("div");
  list.className = "linked-document-list";
  const documents = uniqueValues(documentIdsToRender)
    .map((id) => findDocumentById(id))
    .filter((record): record is DocumentRecord => Boolean(record));
  if (documents.length === 0) return renderEmptyRelation(emptyLabel);
  for (const documentRecord of documents) {
    const article = document.createElement("article");
    article.className = "relation-card relation-card--actionable";
    const heading = document.createElement("h4");
    heading.textContent = getDocumentTitle(documentRecord);
    const meta = document.createElement("p");
    meta.className = "muted";
    meta.textContent = [formatDate(getDocumentDate(documentRecord)), getCompactTypeLabel(documentRecord)].filter(Boolean).join(" · ");
    article.append(heading, meta);
    const badges = createAttributionBadges(getDocumentAttribution(documentRecord), false, documentRecord);
    if (badges) article.appendChild(badges);
    const actions = document.createElement("div");
    actions.className = "document-actions";
    actions.appendChild(createDocumentAction(documentRecord, "Bekijk documentdetails", true));
    const href = getDocumentUrl(documentRecord);
    if (href) {
      const link = document.createElement("a");
      link.href = href;
      link.rel = "noopener noreferrer";
      link.target = "_blank";
      link.textContent = "Open";
      actions.appendChild(link);
    }
    article.appendChild(actions);
    list.appendChild(article);
  }
  return list;
}

function createCompactStreamList(documentIdsToRender: string[], emptyLabel: string): HTMLElement {
  const documents = uniqueValues(documentIdsToRender)
    .map((id) => findDocumentById(id))
    .filter((record): record is DocumentRecord => Boolean(record));
  if (documents.length === 0) return renderEmptyRelation(emptyLabel);

  const list = document.createElement("ul");
  list.className = "compact-stream-list";
  for (const documentRecord of documents) {
    const item = document.createElement("li");
    item.className = "compact-stream-row";

    const fullTitle = getDocumentTitle(documentRecord);
    const titleButton = document.createElement("button");
    titleButton.type = "button";
    titleButton.className = "link-button compact-stream-row__title";
    titleButton.textContent = formatOverviewTitle(fullTitle);
    titleButton.title = fullTitle;
    titleButton.addEventListener("click", () => focusDocumentFromMeetingDetail(documentRecord));
    item.appendChild(titleButton);

    const meta = document.createElement("div");
    meta.className = "compact-stream-row__meta";
    const dateSpan = document.createElement("span");
    dateSpan.textContent = formatDate(getDocumentDate(documentRecord));
    meta.appendChild(dateSpan);

    const attr = getDocumentAttribution(documentRecord);
    if (attr?.outcome) {
      const outcomeBadge = document.createElement("span");
      outcomeBadge.className = `badge badge--outcome-${attr.outcome}`;
      outcomeBadge.title = `Herkomst: ${provenanceBadgeText("outcome", attr.outcome_provenance)}`;
      outcomeBadge.textContent = outcomeLabel(attr.outcome);
      meta.appendChild(outcomeBadge);
    } else if (documentHasBesluitbladWithoutTitleOutcome(documentRecord)) {
      const besluitBadge = document.createElement("span");
      besluitBadge.className = "badge badge--besluitblad";
      besluitBadge.title = "Besluitblad gekoppeld; de stemuitslag staat in het PDF-bestand.";
      besluitBadge.textContent = "Met besluitblad";
      meta.appendChild(besluitBadge);
    }
    const qaBadge = createQaStatusBadge(getDocumentQaStatus(documentRecord), true);
    if (qaBadge) meta.appendChild(qaBadge);
    for (const groupName of (attr?.group_names ?? []).slice(0, 2)) {
      const partyBadge = document.createElement("span");
      partyBadge.className = "badge badge--party";
      partyBadge.title = `Herkomst: ${provenanceBadgeText("party", attr?.actor_provenance ?? "title_match")}`;
      partyBadge.textContent = groupName;
      meta.appendChild(partyBadge);
    }
    item.appendChild(meta);
    list.appendChild(item);
  }
  return list;
}

function createRelationCard(title: string, meta: string, body?: string): HTMLElement {
  const article = document.createElement("article");
  article.className = "relation-card";
  const heading = document.createElement("h4");
  heading.textContent = title;
  const subtitle = document.createElement("p");
  subtitle.className = "muted";
  subtitle.textContent = meta;
  article.append(heading, subtitle);
  if (body) {
    const paragraph = document.createElement("p");
    paragraph.textContent = body;
    article.appendChild(paragraph);
  }
  return article;
}

function renderEmptyRelation(label: string): HTMLElement {
  const paragraph = document.createElement("p");
  paragraph.className = "empty-state";
  paragraph.textContent = label;
  return paragraph;
}

function appendSectionHeading(section: HTMLElement, label: string): void {
  const heading = document.createElement("h3");
  heading.textContent = label;
  section.appendChild(heading);
}

function activeCouncilTerms(): readonly CouncilTermDefinition[] {
  return resolveCouncilTerms(state.data?.latest?.council_terms);
}

function formatMunicipalityDisplayName(latest: { municipality_name?: string; municipality?: string; municipality_id?: string }): string {
  const explicit = pick(latest.municipality_name);
  if (explicit) return explicit;
  const slug = pick(latest.municipality, latest.municipality_id);
  if (!slug) return "";
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function renderSummary(): void {
  const latest = state.data?.latest ?? {};
  const displayName = formatMunicipalityDisplayName(latest);
  const municipality = displayName || pick(latest.municipality, latest.municipality_id) || "-";
  if (displayName) {
    document.title = `Open RIS Monitor, ${displayName}`;
    const brandScope = document.getElementById("brand-scope");
    if (brandScope) brandScope.textContent = `Gemeente ${displayName}`;
    const pageTitle = document.getElementById("page-title");
    if (pageTitle) pageTitle.textContent = `Raadsinformatie ${displayName}`;
  }
  const generatedAt = formatDateTime(latest.generated_at);
  elements.municipality.textContent = municipality;
  elements.municipalityCopy.textContent = municipality;
  elements.documentsSeen.textContent = text(latest.documents_seen);
  elements.documentsNormalized.textContent = text(latest.documents_normalized);
  elements.generatedAt.textContent = generatedAt;
  elements.generatedAtCopy.textContent = generatedAt;
  elements.meetingsCount.textContent = text(state.data?.meetings.length);
  elements.agendaItemsCount.textContent = text(state.data?.agendaItems.length);
  const documents = state.data?.documents ?? [];
  const linkedDocumentCount = documents.filter((record) => relationLabelsForDocument(record).length > 0).length;
  const unknownTypeCount = documents.filter((record) => isUnknownType(pick(record.normalized_document_type, record.normalized_document_type_label, record.type))).length;
  const relationCount = (state.data?.meetingDocumentRelations.length ?? 0) + (state.data?.meetingItemDocumentRelations.length ?? 0);
  elements.linkedDocumentsCount.textContent = text(linkedDocumentCount);
  elements.organizationPositionsCount.textContent = text(state.data?.organizationPositions.length ?? 0);
  const notices: string[] = [];
  const liveFreshness = computeLiveFreshness(
    latest.generated_at ?? state.data?.dashboard?.dataset_generated_at,
    state.data?.dashboard?.freshness,
  );
  if (liveFreshness.status === "stale" && typeof liveFreshness.ageDays === "number") {
    notices.push(`Dataset is verouderd (${liveFreshness.ageDays} dagen oud; laatste export: ${generatedAt}).`);
  } else if (liveFreshness.status === "aging" && typeof liveFreshness.ageDays === "number") {
    notices.push(`Dataset veroudert (${liveFreshness.ageDays} dagen oud; laatste export: ${generatedAt}).`);
  }
  if (documents.length > 0 && linkedDocumentCount === 0 && relationCount > 0) {
    notices.push(`${relationCount} relationele records geladen, maar Geen bruikbare documentkoppelingen in deze export.`);
  }
  if (documents.length > 0 && unknownTypeCount === documents.length) notices.push("Alle documenten hebben nog een onbekend genormaliseerd documenttype.");
  elements.dataQualityNotice.textContent = notices.join(" ");
  elements.dataQualityNotice.hidden = notices.length === 0;
  const relationText = latest.relations_enabled
    ? ` Relationele context: ${latest.relations_summary?.meetings_seen ?? 0} vergaderingen, ${latest.relations_summary?.meeting_items_seen ?? 0} agendapunten. ${linkedDocumentCount} documenten hebben een koppeling.`
    : "";
  const organizationText = (state.data?.organizationPositions.length ?? 0) > 0
    ? ` Organisatie: ${state.data?.organizationPositions.length ?? 0} posities.`
    : "";
  const hydratingText = state.data?.isArchiveHydrating
    ? " Historisch archief (vóór 2025) wordt op de achtergrond aangevuld..."
    : "";
  elements.statusMessage.textContent = `${state.data?.documents.length ?? 0} documenten geladen.${relationText}${organizationText}${hydratingText}`;
}

function populateTypeFilter(): void {
  const previousValue = elements.typeFilter.value;
  elements.typeFilter.replaceChildren();
  const allOption = document.createElement("option");
  allOption.value = "";
  allOption.textContent = "Alle documenttypen";
  elements.typeFilter.appendChild(allOption);

  const options = new Map<string, string>();
  for (const documentRecord of state.data?.documents ?? []) options.set(getCompactType(documentRecord), getCompactTypeLabel(documentRecord));
  for (const [value, label] of [...options.entries()].sort((a, b) => a[1].localeCompare(b[1], "nl"))) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    elements.typeFilter.appendChild(option);
  }
  if ([...options.keys()].includes(previousValue)) elements.typeFilter.value = previousValue;
}

function populatePeriodAndYearSelect(
  selectElement: HTMLSelectElement,
  years: Set<string>,
  previousValue: string,
): void {
  selectElement.replaceChildren();
  const allOpt = document.createElement("option");
  allOpt.value = "";
  allOpt.textContent = "Alle perioden & jaren";
  selectElement.appendChild(allOpt);

  const terms = activeCouncilTerms();
  const termsGroup = document.createElement("optgroup");
  termsGroup.label = "Raadsperiode";
  for (const term of terms) {
    const opt = document.createElement("option");
    opt.value = term.value;
    opt.textContent = term.label;
    termsGroup.appendChild(opt);
  }
  selectElement.appendChild(termsGroup);

  if (years.size > 0) {
    const yearsGroup = document.createElement("optgroup");
    yearsGroup.label = "Kalenderjaar";
    for (const year of [...years].sort((a, b) => b.localeCompare(a))) {
      const opt = document.createElement("option");
      opt.value = year;
      opt.textContent = year;
      yearsGroup.appendChild(opt);
    }
    selectElement.appendChild(yearsGroup);
  }

  if (terms.some((term) => term.value === previousValue) || years.has(previousValue)) {
    selectElement.value = previousValue;
  }
}

function populateFilterDropdowns(): void {
  const prevDocYear = state.documentYearFilter;
  const prevDocOrgan = state.documentOrganFilter;
  const prevDocParty = state.documentPartyFilter;
  const prevMeetingYear = state.meetingYearFilter;
  const prevMeetingDmu = state.meetingDmuFilter;

  const docYears = new Set<string>();
  for (const documentRecord of state.data?.documents ?? []) {
    const year = extractIsoYear(getDocumentDate(documentRecord));
    if (year) docYears.add(year);
  }
  populatePeriodAndYearSelect(elements.yearFilter, docYears, prevDocYear);

  elements.organFilter.replaceChildren();
  for (const [val, label] of [
    ["", "Alle documenten"],
    ["__linked__", "Alleen gekoppeld aan vergadering"],
    ["__unlinked__", "Zonder openbare vergadering"],
  ] as const) {
    const opt = document.createElement("option");
    opt.value = val;
    opt.textContent = label;
    elements.organFilter.appendChild(opt);
  }

  elements.meetingDmuFilter.replaceChildren();
  const allMDmuOpt = document.createElement("option");
  allMDmuOpt.value = "";
  allMDmuOpt.textContent = "Alle organen";
  elements.meetingDmuFilter.appendChild(allMDmuOpt);

  const meetingYears = new Set<string>();
  const dmuNames = new Set<string>();
  for (const meeting of state.data?.meetings ?? []) {
    const year = extractIsoYear(getMeetingDate(meeting));
    if (year) meetingYears.add(year);
    const dmuName = pick(meeting.dmu_name);
    if (dmuName) dmuNames.add(dmuName);
  }
  populatePeriodAndYearSelect(elements.meetingYearFilter, meetingYears, prevMeetingYear);

  for (const dmuName of [...dmuNames].sort((a, b) => a.localeCompare(b, "nl"))) {
    const docOrganOption = document.createElement("option");
    docOrganOption.value = dmuName;
    docOrganOption.textContent = `Orgaan: ${dmuName}`;
    elements.organFilter.appendChild(docOrganOption);

    const meetingDmuOption = document.createElement("option");
    meetingDmuOption.value = dmuName;
    meetingDmuOption.textContent = dmuName;
    elements.meetingDmuFilter.appendChild(meetingDmuOption);
  }
  if (prevDocOrgan === "__linked__" || prevDocOrgan === "__unlinked__" || dmuNames.has(prevDocOrgan)) {
    elements.organFilter.value = prevDocOrgan;
  }
  if (dmuNames.has(prevMeetingDmu)) elements.meetingDmuFilter.value = prevMeetingDmu;

  elements.partyFilter.replaceChildren();
  const allPartyOpt = document.createElement("option");
  allPartyOpt.value = "";
  allPartyOpt.textContent = "Alle fracties";
  elements.partyFilter.appendChild(allPartyOpt);

  const fracties = (state.data?.organizationGroups ?? [])
    .filter((group) => normalizedGroupType(group) === "fractie")
    .sort((a, b) => pick(a.name).localeCompare(pick(b.name), "nl"));
  const fractieIds = new Set<string>();
  for (const fractie of fracties) {
    const gId = pick(fractie.id, fractie.source_id);
    if (!gId) continue;
    fractieIds.add(gId);
    const option = document.createElement("option");
    option.value = gId;
    option.textContent = pick(fractie.name, gId);
    elements.partyFilter.appendChild(option);
  }
  if (fractieIds.has(prevDocParty)) elements.partyFilter.value = prevDocParty;
}

function createFilterChip(label: string, onClear: () => void): HTMLButtonElement {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "filter-chip";
  chip.textContent = `${label} ×`;
  chip.title = `Verwijder filter: ${label}`;
  chip.addEventListener("click", onClear);
  return chip;
}

function resetDocumentFilters(): void {
  elements.searchInput.value = "";
  elements.typeFilter.value = "";
  state.documentYearFilter = "";
  elements.yearFilter.value = "";
  state.documentOrganFilter = "";
  elements.organFilter.value = "";
  state.documentPartyFilter = "";
  elements.partyFilter.value = "";
  state.documentOutcomeFilter = "";
  elements.outcomeFilter.value = "";
  state.documentPersonFilter = "";
  state.documentPersonLabel = "";
  state.currentPage = 1;
}

function renderActiveDocumentFilterChips(): void {
  const drawerCount =
    Number(Boolean(state.documentOrganFilter)) +
    Number(Boolean(state.documentPartyFilter)) +
    Number(Boolean(state.documentOutcomeFilter));
  elements.toggleDocumentFilters.textContent = drawerCount > 0 ? `Filters (${drawerCount})` : "Filters";
  elements.toggleDocumentFilters.classList.toggle(
    "is-active",
    !elements.documentFiltersDrawer.hidden || drawerCount > 0,
  );

  const chips: HTMLButtonElement[] = [];
  const selectedType = elements.typeFilter.value;
  if (selectedType) {
    const typeLabel = elements.typeFilter.selectedOptions[0]?.textContent || selectedType;
    chips.push(
      createFilterChip(`Type: ${typeLabel}`, () => {
        elements.typeFilter.value = "";
        state.currentPage = 1;
        applyFilters();
        syncHashQueryState();
      }),
    );
  }
  if (state.documentYearFilter) {
    chips.push(
      createFilterChip(periodOrYearLabel(state.documentYearFilter, activeCouncilTerms()), () => {
        state.documentYearFilter = "";
        elements.yearFilter.value = "";
        state.currentPage = 1;
        applyFilters();
        syncHashQueryState();
      }),
    );
  }
  if (state.documentOrganFilter) {
    const organLabel =
      state.documentOrganFilter === "__linked__"
        ? "Gekoppeld aan vergadering"
        : state.documentOrganFilter === "__unlinked__"
          ? "Zonder openbare vergadering"
          : `Orgaan: ${state.documentOrganFilter}`;
    chips.push(
      createFilterChip(organLabel, () => {
        state.documentOrganFilter = "";
        elements.organFilter.value = "";
        state.currentPage = 1;
        applyFilters();
        syncHashQueryState();
      }),
    );
  }
  if (state.documentPartyFilter) {
    const matchedGroup = (state.data?.organizationGroups ?? []).find(
      (group) => pick(group.id, group.source_id) === state.documentPartyFilter,
    );
    const partyLabel = pick(matchedGroup?.name, state.documentPartyFilter);
    chips.push(
      createFilterChip(`Fractie (in titel): ${partyLabel}`, () => {
        state.documentPartyFilter = "";
        elements.partyFilter.value = "";
        state.currentPage = 1;
        applyFilters();
        syncHashQueryState();
      }),
    );
  }
  if (state.documentOutcomeFilter) {
    const outLabelMap: Record<string, string> = {
      __any__: "Met vermelde uitkomst in titel",
      besluitblad: "Met besluitblad (uitslag in PDF)",
      qa_answered: "Vragen met gekoppelde beantwoording",
      qa_unanswered: "Vragen zonder gekoppelde antwoordbrief",
      qa_answer_doc: "Alleen antwoordbrieven college",
    };
    const outLabel =
      outLabelMap[state.documentOutcomeFilter] ?? outcomeLabel(state.documentOutcomeFilter);
    chips.push(
      createFilterChip(`Status: ${outLabel}`, () => {
        state.documentOutcomeFilter = "";
        elements.outcomeFilter.value = "";
        state.currentPage = 1;
        applyFilters();
        syncHashQueryState();
      }),
    );
  }
  if (state.documentPersonFilter) {
    chips.push(
      createFilterChip(
        `Indiener (in titel): ${state.documentPersonLabel || state.documentPersonFilter}`,
        () => {
          state.documentPersonFilter = "";
          state.documentPersonLabel = "";
          state.currentPage = 1;
          applyFilters();
          syncHashQueryState();
        },
      ),
    );
  }

  const hasPoliticalFilter = Boolean(state.documentPartyFilter || state.documentPersonFilter);
  if (chips.length === 0 && !hasPoliticalFilter) {
    elements.activeDocumentFilters.hidden = true;
    elements.activeDocumentFilters.replaceChildren();
    return;
  }

  elements.activeDocumentFilters.hidden = false;
  elements.activeDocumentFilters.replaceChildren();
  if (chips.length > 0) {
    const chipsRow = document.createElement("div");
    chipsRow.className = "active-filters-chips";
    for (const chip of chips) chipsRow.appendChild(chip);
    if (chips.length >= 2 || Boolean(elements.searchInput.value.trim())) {
      const clearAll = document.createElement("button");
      clearAll.type = "button";
      clearAll.className = "link-button";
      clearAll.textContent = "Wis filters";
      clearAll.addEventListener("click", () => {
        resetDocumentFilters();
        applyFilters();
        syncHashQueryState();
      });
      chipsRow.appendChild(clearAll);
    }
    elements.activeDocumentFilters.appendChild(chipsRow);
  }

  if (hasPoliticalFilter) {
    const note = document.createElement("p");
    note.className = "political-context-note";
    note.textContent =
      "Toont alleen stukken waarvan de fractie of naam in de officiële titel staat. Aantallen hangen samen met zittingsduur, fractiegrootte en rol (coalitie of oppositie) per raadsperiode.";
    elements.activeDocumentFilters.appendChild(note);
  }
}

function searchBlob(documentRecord: DocumentRecord): string {
  const cacheKey = getDocumentCacheKey(documentRecord);
  const cached = derivedCaches.documentSearchBlobByKey.get(cacheKey);
  if (cached !== undefined) return cached;

  const docDate = getDocumentDate(documentRecord);
  const attr = getDocumentAttribution(documentRecord);
  const attrText = attr
    ? [outcomeLabel(attr.outcome), ...attr.group_names, ...attr.person_names].filter(Boolean).join(" ")
    : "";
  const blob = foldDiacritics(
    [
      getDocumentTitle(documentRecord),
      documentRecord.description,
      documentRecord.filename,
      documentRecord.document_type,
      documentRecord.normalized_document_type,
      documentRecord.normalized_document_type_label,
      documentRecord.source_id,
      documentRecord.source_object_id,
      docDate,
      formatDate(docDate),
      attrText,
      relationLabelsForDocument(documentRecord).join(" "),
    ]
      .filter(Boolean)
      .join(" "),
  );
  derivedCaches.documentSearchBlobByKey.set(cacheKey, blob);
  return blob;
}

function documentMatchesOrganFilter(documentRecord: DocumentRecord, organFilter: string): boolean {
  if (!organFilter) return true;
  const mIds = relatedMeetingIds(documentRecord);
  const iIds = relatedAgendaItemIds(documentRecord);
  const isLinked = mIds.length > 0 || iIds.length > 0;
  if (organFilter === "__linked__") return isLinked;
  if (organFilter === "__unlinked__") return !isLinked;
  for (const mId of mIds) {
    const meeting = state.indexes?.meetingsById.get(mId);
    if (pick(meeting?.dmu_name) === organFilter) return true;
  }
  for (const iId of iIds) {
    const item = state.indexes?.agendaItemsById.get(iId);
    const meeting = state.indexes?.meetingsById.get(getAgendaItemMeetingId(item));
    if (pick(meeting?.dmu_name) === organFilter) return true;
  }
  return false;
}

function sortDocuments(records: DocumentRecord[]): DocumentRecord[] {
  const sorted = [...records];
  const byTitle = (a: DocumentRecord, b: DocumentRecord) => getDocumentTitle(a).localeCompare(getDocumentTitle(b), "nl");
  const byType = (a: DocumentRecord, b: DocumentRecord) => getCompactTypeLabel(a).localeCompare(getCompactTypeLabel(b), "nl");
  const bySize = (a: DocumentRecord, b: DocumentRecord) => Number(getDocumentSize(a) ?? 0) - Number(getDocumentSize(b) ?? 0);
  const byDate = (a: DocumentRecord, b: DocumentRecord) => timestamp(getDocumentDate(a)) - timestamp(getDocumentDate(b));
  switch (state.sortMode) {
    case "date-asc": return sorted.sort(byDate);
    case "title-asc": return sorted.sort(byTitle);
    case "type-asc": return sorted.sort(byType);
    case "size-desc": return sorted.sort((a, b) => bySize(b, a));
    case "size-asc": return sorted.sort(bySize);
    case "date-desc":
    default: return sorted.sort((a, b) => byDate(b, a));
  }
}

function documentMatchesPoliticalFilters(documentRecord: DocumentRecord): boolean {
  if (!state.documentPartyFilter && !state.documentOutcomeFilter && !state.documentPersonFilter) {
    return true;
  }
  const attr = getDocumentAttribution(documentRecord);
  if (state.documentPartyFilter) {
    if (!attr || !attr.group_ids.includes(state.documentPartyFilter)) return false;
  }
  if (state.documentOutcomeFilter) {
    const outFilter = state.documentOutcomeFilter;
    if (outFilter === "besluitblad") {
      if (!documentHasBesluitbladWithoutTitleOutcome(documentRecord)) return false;
    } else if (outFilter === "qa_answered") {
      if (getDocumentQaStatus(documentRecord) !== "answered") return false;
    } else if (outFilter === "qa_answer_doc") {
      if (getDocumentQaStatus(documentRecord) !== "answer_doc") return false;
    } else if (outFilter === "qa_unanswered") {
      const kind = attr?.instrument_kind ?? classifyInstrumentKind(documentRecord);
      const qaStatus = getDocumentQaStatus(documentRecord);
      if (kind !== "question" || qaStatus === "answered" || qaStatus === "answer_doc") return false;
    } else if (outFilter === "__any__") {
      if (!attr?.outcome) return false;
    } else if (attr?.outcome !== outFilter) {
      return false;
    }
  }
  if (state.documentPersonFilter) {
    const allowedIds = state.attributionIndex?.documentIdsByPersonKey.get(state.documentPersonFilter) ?? [];
    if (!documentIds(documentRecord).some((id) => allowedIds.includes(id))) {
      return false;
    }
  }
  return true;
}

function applyFilters(): void {
  const rawQuery = elements.searchInput.value.trim();
  const tokens = tokenizeQuery(rawQuery);
  const type = elements.typeFilter.value;
  const year = state.documentYearFilter;
  const organ = state.documentOrganFilter;
  const terms = activeCouncilTerms();
  let records = (state.data?.documents ?? []).filter((documentRecord) => {
    if (type && getCompactType(documentRecord) !== type) return false;
    if (year && !matchesPeriodOrYear(getDocumentDate(documentRecord), year, terms)) return false;
    if (!documentMatchesOrganFilter(documentRecord, organ)) return false;
    if (!documentMatchesPoliticalFilters(documentRecord)) return false;
    return matchesSearchTokens(searchBlob(documentRecord), tokens);
  });
  records = sortDocuments(records);
  state.filteredDocuments = records;
  renderActiveDocumentFilterChips();
  renderDocuments();
  renderCrossSearchResults(rawQuery, elements.crossSearchResults, false);
}

function hasAnyDocumentFilenameMetadata(records: DocumentRecord[]): boolean {
  return records.some((record) => Boolean(getDocumentFilename(record)));
}

function hasAnyDocumentSizeMetadata(records: DocumentRecord[]): boolean {
  return records.some((record) => Boolean(getDocumentSize(record)));
}

function getVisibleDocumentColumnCount(showFilenameColumn: boolean, showSizeColumn: boolean): number {
  return 4 + Number(showFilenameColumn) + Number(showSizeColumn);
}

function setColumnVisibilityForTable(tableSelector: string, headerLabel: string, visible: boolean): void {
  for (const table of Array.from(document.querySelectorAll(tableSelector))) {
    const headers = Array.from(table.querySelectorAll<HTMLTableCellElement>("thead th"));
    const header = headers.find((cell) => cell.textContent?.trim() === headerLabel);
    if (header) header.hidden = !visible;
  }
}

function setTableColumnVisibility(headerLabel: string, visible: boolean): void {
  setColumnVisibilityForTable(".documents-table", headerLabel, visible);
}

function createDocumentTitleCell(documentRecord: DocumentRecord): HTMLTableCellElement {
  const cell = document.createElement("td");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "link-button document-title-button";
  button.textContent = getDocumentTitle(documentRecord);
  button.addEventListener("click", () => focusDocumentFromDocumentList(documentRecord));
  cell.appendChild(button);
  const badges = createAttributionBadges(getDocumentAttribution(documentRecord), false, documentRecord);
  if (badges) cell.appendChild(badges);
  const labels = relationLabelsForDocument(documentRecord).slice(0, 3);
  if (labels.length > 0) {
    const list = document.createElement("ul");
    list.className = "relation-context";
    for (const label of labels) {
      const item = document.createElement("li");
      item.textContent = label;
      list.appendChild(item);
    }
    cell.appendChild(list);
  }
  return cell;
}

function createDocumentActionsCell(documentRecord: DocumentRecord): HTMLTableCellElement {
  const cell = document.createElement("td");
  const actionList = document.createElement("div");
  actionList.className = "document-actions";
  actionList.appendChild(createDocumentAction(documentRecord));
  const href = getDocumentUrl(documentRecord);
  if (href) {
    const link = document.createElement("a");
    link.href = href;
    link.textContent = "Open";
    link.rel = "noopener noreferrer";
    link.target = "_blank";
    actionList.appendChild(link);
  }
  cell.appendChild(actionList);
  return cell;
}

function renderDocuments(): void {
  const total = state.filteredDocuments.length;
  const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
  state.currentPage = Math.min(Math.max(state.currentPage, 1), totalPages);
  const start = (state.currentPage - 1) * state.pageSize;
  const pageRecords = state.filteredDocuments.slice(start, start + state.pageSize);
  const allDocuments = state.data?.documents ?? [];
  const showFilenameColumn = state.showFilenameColumn && hasAnyDocumentFilenameMetadata(allDocuments);
  const showSizeColumn = hasAnyDocumentSizeMetadata(allDocuments);
  setTableColumnVisibility("Bestand", showFilenameColumn);
  setTableColumnVisibility("Grootte", showSizeColumn);
  elements.resultCount.textContent = `${total} document(en)`;
  elements.visibleDocumentsCount.textContent = `${total} zichtbaar`;
  elements.tableBody.replaceChildren();
  if (pageRecords.length === 0) {
    const row = document.createElement("tr");
    const cell = createCell("Geen documenten gevonden.");
    cell.colSpan = getVisibleDocumentColumnCount(showFilenameColumn, showSizeColumn);
    row.appendChild(cell);
    elements.tableBody.appendChild(row);
  }
  for (const documentRecord of pageRecords) {
    const row = document.createElement("tr");
    const documentId = getDocumentId(documentRecord);
    if (state.selectedDocumentId && documentIds(documentRecord).includes(state.selectedDocumentId)) row.className = "is-selected";
    row.appendChild(createCell(formatDate(getDocumentDate(documentRecord))));
    row.appendChild(createCell(getCompactTypeLabel(documentRecord)));
    row.appendChild(createDocumentTitleCell(documentRecord));
    if (showFilenameColumn) row.appendChild(createCell(text(getDocumentFilename(documentRecord), unavailable("Geen bestandsmetadata"))));
    if (showSizeColumn) row.appendChild(createCell(formatDocumentSize(documentRecord)));
    row.appendChild(createDocumentActionsCell(documentRecord));
    row.dataset.documentId = documentId;
    elements.tableBody.appendChild(row);
  }
  const pageText = `Pagina ${state.currentPage} van ${totalPages}`;
  elements.pageInfoTop.textContent = pageText;
  elements.pageInfoBottom.textContent = pageText;
  for (const button of [elements.previousTop, elements.previousBottom]) button.disabled = state.currentPage <= 1;
  for (const button of [elements.nextTop, elements.nextBottom]) button.disabled = state.currentPage >= totalPages;
}

function renderDocumentDetail(documentRecord: DocumentRecord): void {
  const ids = documentIds(documentRecord);
  const primaryId = ids[0] ?? "";
  const meetingIds = relatedMeetingIds(documentRecord);
  const itemIds = relatedAgendaItemIds(documentRecord);
  const versions = relatedVersions(documentRecord);
  const title = getDocumentTitle(documentRecord);
  elements.documentDetail.hidden = false;
  elements.documentDetailTitle.textContent = title;
  elements.documentDetailBody.replaceChildren();

  const grid = document.createElement("div");
  grid.className = "document-detail-grid";
  const meta = document.createElement("dl");
  meta.className = "summary-list document-detail-meta";
  appendDefinition(meta, "Datum", formatDate(getDocumentDate(documentRecord)));
  appendDefinition(meta, "Compact type", getCompactTypeLabel(documentRecord));
  appendDefinition(meta, "Bron documenttype", getSourceDocumentType(documentRecord));
  const filename = getDocumentFilename(documentRecord);
  if (filename) appendDefinition(meta, "Bestand", filename);
  const size = formatDocumentSize(documentRecord);
  if (size !== "Geen bestandsgrootte beschikbaar") appendDefinition(meta, "Grootte", size);
  appendDefinition(meta, "Document ID", text(primaryId, unavailable("Geen document-ID")));
  appendDefinition(meta, "Bron-ID", text(pick(documentRecord.source_id, documentRecord.source_object_id), unavailable()));
  appendDefinition(meta, "Schema", text(documentRecord.schema_version, unavailable()));
  const docAttribution = getDocumentAttribution(documentRecord);
  if (docAttribution?.outcome) {
    appendDefinition(
      meta,
      provenanceBadgeText("outcome", docAttribution.outcome_provenance),
      outcomeLabel(docAttribution.outcome),
    );
  }
  if (docAttribution && docAttribution.group_names.length > 0) {
    appendDefinition(
      meta,
      provenanceBadgeText("party", docAttribution.actor_provenance),
      docAttribution.group_names.join(", "),
    );
  }
  if (docAttribution && docAttribution.person_names.length > 0) {
    appendDefinition(
      meta,
      provenanceBadgeText("person", docAttribution.actor_provenance),
      docAttribution.person_names.join(", "),
    );
  }
  grid.appendChild(meta);

  const actions = document.createElement("div");
  actions.className = "document-detail-actions";
  const downloadHref = getDocumentUrl(documentRecord);
  if (downloadHref) {
    const link = document.createElement("a");
    link.className = "primary-link";
    link.href = downloadHref;
    link.rel = "noopener noreferrer";
    link.target = "_blank";
    link.textContent = "Open document";
    actions.appendChild(link);
  } else {
    actions.appendChild(renderEmptyRelation("Geen veilige documentlink beschikbaar in de metadata."));
  }
  const detailBadges = createAttributionBadges(docAttribution, true, documentRecord);
  if (detailBadges) actions.appendChild(detailBadges);
  if (docAttribution && docAttribution.group_ids.length > 0) {
    for (let i = 0; i < docAttribution.group_ids.length; i += 1) {
      const gId = docAttribution.group_ids[i] ?? "";
      const gName = docAttribution.group_names[i] ?? gId;
      if (!gId) continue;
      const partyBtn = document.createElement("button");
      partyBtn.type = "button";
      partyBtn.className = "secondary-button";
      partyBtn.textContent = `Bekijk fractie ${gName}`;
      partyBtn.addEventListener("click", () => {
        state.organizationGroupTypeFilter = "fractie";
        state.organizationGroupFilter = gId;
        state.organizationStatusFilter = "active";
        elements.organizationStatusFilter.value = "active";
        setActiveView("organization", true, true);
        renderOrganization();
      });
      actions.appendChild(partyBtn);
    }
  }
  grid.appendChild(actions);
  elements.documentDetailBody.appendChild(grid);

  const matchedAnswerId = ids
    .map((id) => state.attributionIndex?.answeredByDocumentId.get(id) ?? "")
    .find(Boolean);
  const matchedAnswerDoc = matchedAnswerId ? findDocumentById(matchedAnswerId) : undefined;
  if (matchedAnswerDoc) {
    const qaBox = document.createElement("div");
    qaBox.className = "qa-pair-box";
    const info = document.createElement("span");
    info.innerHTML = "";
    const strong = document.createElement("strong");
    strong.textContent = "Schriftelijke beantwoording gevonden: ";
    const titleText = document.createElement("span");
    titleText.textContent = `${getDocumentTitle(matchedAnswerDoc)} (${formatDate(getDocumentDate(matchedAnswerDoc))})`;
    info.append(strong, titleText);
    const openAnsBtn = createDocumentAction(matchedAnswerDoc, "Open beantwoording →", false);
    qaBox.append(info, openAnsBtn);
    elements.documentDetailBody.appendChild(qaBox);
  }

  const matchedQuestionIds = uniqueValues(
    ids.flatMap((id) => state.attributionIndex?.questionIdsByAnswerId.get(id) ?? []),
  );
  const matchedQuestionDocs = matchedQuestionIds
    .map((qId) => findDocumentById(qId))
    .filter((doc): doc is DocumentRecord => Boolean(doc));
  if (matchedQuestionDocs.length > 0) {
    const qaBox = document.createElement("div");
    qaBox.className = "qa-pair-box";
    const strong = document.createElement("strong");
    strong.textContent = "Bijbehorende vragen:";
    qaBox.appendChild(strong);
    for (const qDoc of matchedQuestionDocs.slice(0, 3)) {
      qaBox.appendChild(
        createDocumentAction(
          qDoc,
          `${getDocumentTitle(qDoc)} (${formatDate(getDocumentDate(qDoc))})`,
          false,
        ),
      );
    }
    elements.documentDetailBody.appendChild(qaBox);
  }

  const metadataIssues = [
    isUnknownType(pick(documentRecord.normalized_document_type, documentRecord.normalized_document_type_label, documentRecord.type)) ? "compact documenttype ontbreekt" : "",
    getDocumentFilename(documentRecord) ? "" : "bestandsnaam ontbreekt",
    getDocumentSize(documentRecord) ? "" : "bestandsgrootte ontbreekt",
    downloadHref ? "" : "documentlink ontbreekt",
  ].filter(Boolean);
  if (metadataIssues.length > 0) {
    const notice = document.createElement("p");
    notice.className = "metadata-notice";
    notice.textContent = `Metadata beperkt in huidige export: ${metadataIssues.join(", ")}.`;
    elements.documentDetailBody.appendChild(notice);
  }

  if (pick(documentRecord.description) && pick(documentRecord.description) !== title) {
    const description = document.createElement("p");
    description.className = "document-description";
    description.textContent = text(documentRecord.description);
    elements.documentDetailBody.appendChild(description);
  }

  const lineageSteps: LineageStep[] =
    state.indexes && state.subjectIndex
      ? buildDocumentLineage(documentRecord, state.indexes, state.subjectIndex)
      : [];
  if (lineageSteps.length > 0) {
    const lineageSection = document.createElement("section");
    lineageSection.className = "detail-section detail-section--wide lineage-section";
    appendSectionHeading(lineageSection, "Behandelhistorie (Lineage)");
    const timeline = document.createElement("ol");
    timeline.className = "lineage-timeline";
    for (const step of lineageSteps) {
      const li = document.createElement("li");
      li.className = `lineage-step lineage-step--${step.bodyKind}`;
      const header = document.createElement("div");
      header.className = "lineage-step__header";

      const bodyBadge = document.createElement("span");
      bodyBadge.className = `badge badge--${step.bodyKind}`;
      bodyBadge.textContent = bodyKindLabel(step.bodyKind);
      header.appendChild(bodyBadge);

      const matchBadge = document.createElement("span");
      matchBadge.className = `badge badge--match-${step.matchKind}`;
      matchBadge.textContent =
        step.matchKind === "direct"
          ? "Gekoppeld stuk"
          : step.matchKind === "dossier"
            ? "Zelfde dossier"
            : "Verwant agendapunt";
      header.appendChild(matchBadge);

      const dateSpan = document.createElement("span");
      dateSpan.className = "muted";
      dateSpan.textContent = [formatDate(step.meetingDate), step.dmuName].filter(Boolean).join(" · ");
      header.appendChild(dateSpan);
      li.appendChild(header);

      const stepTitle = document.createElement("strong");
      stepTitle.className = "lineage-step__title";
      stepTitle.textContent = step.meetingTitle;
      li.appendChild(stepTitle);

      if (step.agendaItemTitle) {
        const agendaP = document.createElement("p");
        agendaP.className = "muted lineage-step__agenda";
        agendaP.textContent = `Agendapunt: ${step.agendaItemTitle}`;
        li.appendChild(agendaP);
      }

      const meeting = findMeetingById(step.meetingId);
      if (meeting) {
        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.className = "link-button";
        openBtn.textContent = "Bekijk vergaderdetails";
        openBtn.addEventListener("click", () => {
          setActiveView("meetings", true, false);
          selectMeeting(meeting, true);
        });
        li.appendChild(openBtn);
      }
      timeline.appendChild(li);
    }
    lineageSection.appendChild(timeline);
    elements.documentDetailBody.appendChild(lineageSection);
  }

  const relations = document.createElement("div");
  relations.className = "detail-sections";
  const meetingsSection = document.createElement("section");
  meetingsSection.className = "detail-section";
  appendSectionHeading(meetingsSection, "Gekoppelde vergaderingen");
  if (meetingIds.length === 0) meetingsSection.appendChild(renderEmptyRelation("Geen gekoppelde vergadering gevonden in de huidige public export."));
  for (const meetingId of meetingIds) {
    const meeting = state.indexes?.meetingsById.get(meetingId);
    const card = createRelationCard(getMeetingTitle(meeting), [formatDate(getMeetingDate(meeting)), pick(meeting?.dmu_name), meetingId].filter(Boolean).join(" · ") || "Vergadering", text(meeting?.description, ""));
    if (meeting) {
      const openMeetingBtn = document.createElement("button");
      openMeetingBtn.type = "button";
      openMeetingBtn.className = "link-button";
      openMeetingBtn.textContent = "Bekijk vergaderdetails";
      openMeetingBtn.addEventListener("click", () => {
        setActiveView("meetings", true, false);
        selectMeeting(meeting, true);
      });
      card.appendChild(openMeetingBtn);
    }
    meetingsSection.appendChild(card);
  }
  relations.appendChild(meetingsSection);

  const agendaSection = document.createElement("section");
  agendaSection.className = "detail-section";
  appendSectionHeading(agendaSection, "Gekoppelde agendapunten");
  if (itemIds.length === 0) agendaSection.appendChild(renderEmptyRelation("Geen gekoppeld agendapunt gevonden in de huidige public export."));
  const currentDocIdSet = new Set(ids);
  for (const itemId of itemIds) {
    const item = state.indexes?.agendaItemsById.get(itemId);
    const meeting = state.indexes?.meetingsById.get(getAgendaItemMeetingId(item));
    const card = createRelationCard(getAgendaItemTitle(item), [getMeetingTitle(meeting), formatDate(getMeetingDate(meeting))].filter(Boolean).join(" · ") || "Agendapunt", text(item?.description, ""));
    if (meeting) {
      const openMeetingBtn = document.createElement("button");
      openMeetingBtn.type = "button";
      openMeetingBtn.className = "link-button";
      openMeetingBtn.textContent = "Open bijbehorende vergadering";
      openMeetingBtn.addEventListener("click", () => {
        setActiveView("meetings", true, false);
        selectMeeting(meeting, true);
      });
      card.appendChild(openMeetingBtn);
    }
    const siblingDocIds = linkedDocumentIdsForAgendaItem(itemId).filter((sibId) => {
      const sibDoc = findDocumentById(sibId);
      if (!sibDoc) return false;
      return !documentIds(sibDoc).some((key) => currentDocIdSet.has(key));
    });
    if (siblingDocIds.length > 0) {
      const dossierBox = document.createElement("div");
      dossierBox.className = "dossier-box";
      const dossierHeading = document.createElement("p");
      dossierHeading.className = "dossier-box__title";
      dossierHeading.textContent = `Dossier bij dit agendapunt (${siblingDocIds.length} verwante stukken)`;
      dossierBox.append(dossierHeading, createInlineDocumentLinks(siblingDocIds, ""));
      card.appendChild(dossierBox);
    }
    agendaSection.appendChild(card);
  }
  relations.appendChild(agendaSection);

  const versionsSection = document.createElement("section");
  versionsSection.className = "detail-section";
  appendSectionHeading(versionsSection, "Versies");
  if (versions.length === 0) versionsSection.appendChild(renderEmptyRelation("Geen aparte versiehistorie gevonden."));
  for (const version of versions.slice(0, 10)) {
    versionsSection.appendChild(createRelationCard("Documentversie", [formatDateTime(version.retrieved_at), pick(version.id, version.source_id)].filter(Boolean).join(" · ") || "Versie", ""));
  }
  relations.appendChild(versionsSection);
  elements.documentDetailBody.appendChild(relations);
}

function selectDocument(documentRecord: DocumentRecord, scroll = true): void {
  state.selectedDocumentId = getDocumentId(documentRecord) || null;
  renderDocumentDetail(documentRecord);
  renderDocuments();
  if (scroll) elements.documentDetail.scrollIntoView({ block: "start", behavior: "smooth" });
}

function clearDocumentSelection(): void {
  state.selectedDocumentId = null;
  elements.documentDetail.hidden = true;
  elements.documentDetailTitle.textContent = "Documentdetails";
  elements.documentDetailBody.replaceChildren();
  renderDocuments();
}

function meetingSearchBlob(meeting: MeetingRecord): string {
  const meetingId = getMeetingId(meeting);
  const cached = derivedCaches.meetingSearchBlobById.get(meetingId);
  if (cached !== undefined) return cached;

  const agendaText = agendaItemIdsForMeeting(meetingId)
    .map((itemId) => state.indexes?.agendaItemsById.get(itemId))
    .map((item) => [getAgendaItemTitle(item), item?.description, item?.number].filter(Boolean).join(" "))
    .join(" ");
  const blob = foldDiacritics(
    [
      getMeetingTitle(meeting),
      getMeetingDate(meeting),
      formatDate(getMeetingDate(meeting)),
      meeting.description,
      meeting.dmu_name,
      meeting.location,
      meetingId,
      agendaText,
    ]
      .filter(Boolean)
      .join(" "),
  );
  derivedCaches.meetingSearchBlobById.set(meetingId, blob);
  return blob;
}

function isFutureMeeting(meeting: MeetingRecord): boolean {
  const meetingDate = parseDateValue(getMeetingDate(meeting));
  if (!meetingDate) return false;
  return meetingDate > new Date(new Date().toDateString());
}

function matchesMeetingDateFilter(meeting: MeetingRecord): boolean {
  if (state.meetingDateFilter === "all") return true;
  const future = isFutureMeeting(meeting);
  return state.meetingDateFilter === "future" ? future : !future;
}

function matchesMeetingScope(
  meeting: MeetingRecord,
  scope: ViewerState["meetingScopeFilter"],
): boolean {
  if (scope === "all") return true;
  const kind = getMeetingBodyKind(meeting);
  if (scope === "raad-commissie") return kind !== "college";
  return kind === scope;
}

function filteredMeetings(): MeetingRecord[] {
  const query = state.meetingQuery.trim();
  const tokens = tokenizeQuery(query);
  const cacheKey = `${foldDiacritics(query)}|${state.meetingScopeFilter}|${state.meetingYearFilter}|${state.meetingDmuFilter}|${state.meetingDateFilter}|${state.meetingSortMode}`;
  const cached = derivedCaches.filteredMeetingsByKey.get(cacheKey);
  if (cached) return cached;

  const terms = activeCouncilTerms();
  const meetings = (state.data?.meetings ?? []).filter((meeting) => {
    if (!matchesMeetingScope(meeting, state.meetingScopeFilter)) return false;
    if (state.meetingYearFilter && !matchesPeriodOrYear(getMeetingDate(meeting), state.meetingYearFilter, terms)) return false;
    if (state.meetingDmuFilter && pick(meeting.dmu_name) !== state.meetingDmuFilter) return false;
    if (!matchesMeetingDateFilter(meeting)) return false;
    return matchesSearchTokens(meetingSearchBlob(meeting), tokens);
  });
  const byDate = (a: MeetingRecord, b: MeetingRecord) => timestamp(getMeetingDate(a)) - timestamp(getMeetingDate(b));
  const sortedMeetings = [...meetings].sort((a, b) => state.meetingSortMode === "date-asc" ? byDate(a, b) : byDate(b, a));
  derivedCaches.filteredMeetingsByKey.set(cacheKey, sortedMeetings);
  return sortedMeetings;
}

function resetMeetingFilters(): void {
  state.meetingQuery = "";
  elements.meetingSearchInput.value = "";
  state.meetingScopeFilter = "raad-commissie";
  elements.meetingScopeFilter.value = "raad-commissie";
  state.meetingYearFilter = "";
  elements.meetingYearFilter.value = "";
  state.meetingDmuFilter = "";
  elements.meetingDmuFilter.value = "";
  state.meetingDateFilter = "all";
  elements.meetingDateFilter.value = "all";
  state.meetingCurrentPage = 1;
}

function renderActiveMeetingFilterChips(): void {
  const drawerCount = Number(state.meetingDateFilter !== "all");
  elements.toggleMeetingFilters.textContent = drawerCount > 0 ? `Filters (${drawerCount})` : "Filters";
  elements.toggleMeetingFilters.classList.toggle(
    "is-active",
    !elements.meetingFiltersDrawer.hidden || drawerCount > 0,
  );

  const chips: HTMLButtonElement[] = [];
  if (state.meetingScopeFilter !== "raad-commissie") {
    const scopeLabel = elements.meetingScopeFilter.selectedOptions[0]?.textContent || state.meetingScopeFilter;
    chips.push(
      createFilterChip(`Laag: ${scopeLabel}`, () => {
        state.meetingScopeFilter = "raad-commissie";
        elements.meetingScopeFilter.value = "raad-commissie";
        state.meetingCurrentPage = 1;
        renderMeetings();
        syncHashQueryState();
      }),
    );
  }
  if (state.meetingDmuFilter) {
    chips.push(
      createFilterChip(`Orgaan: ${state.meetingDmuFilter}`, () => {
        state.meetingDmuFilter = "";
        elements.meetingDmuFilter.value = "";
        state.meetingCurrentPage = 1;
        renderMeetings();
        syncHashQueryState();
      }),
    );
  }
  if (state.meetingYearFilter) {
    chips.push(
      createFilterChip(periodOrYearLabel(state.meetingYearFilter, activeCouncilTerms()), () => {
        state.meetingYearFilter = "";
        elements.meetingYearFilter.value = "";
        state.meetingCurrentPage = 1;
        renderMeetings();
        syncHashQueryState();
      }),
    );
  }
  if (state.meetingDateFilter !== "all") {
    const momentLabel = state.meetingDateFilter === "future" ? "Toekomstig" : "Tot en met vandaag";
    chips.push(
      createFilterChip(`Moment: ${momentLabel}`, () => {
        state.meetingDateFilter = "all";
        elements.meetingDateFilter.value = "all";
        state.meetingCurrentPage = 1;
        renderMeetings();
        syncHashQueryState();
      }),
    );
  }

  if (chips.length === 0) {
    elements.activeMeetingFilters.hidden = true;
    elements.activeMeetingFilters.replaceChildren();
    return;
  }

  elements.activeMeetingFilters.hidden = false;
  elements.activeMeetingFilters.replaceChildren();
  const chipsRow = document.createElement("div");
  chipsRow.className = "active-filters-chips";
  for (const chip of chips) chipsRow.appendChild(chip);
  if (chips.length >= 2 || Boolean(state.meetingQuery.trim())) {
    const clearAll = document.createElement("button");
    clearAll.type = "button";
    clearAll.className = "link-button";
    clearAll.textContent = "Wis filters";
    clearAll.addEventListener("click", () => {
      resetMeetingFilters();
      renderMeetings();
      syncHashQueryState();
    });
    chipsRow.appendChild(clearAll);
  }
  elements.activeMeetingFilters.appendChild(chipsRow);
}

function ensureMeetingVisible(meetingId: string): void {
  let meetings = filteredMeetings();
  let index = meetings.findIndex((meeting) => getMeetingId(meeting) === meetingId);
  if (index < 0) {
    state.meetingScopeFilter = "all";
    elements.meetingScopeFilter.value = "all";
    state.meetingYearFilter = "";
    elements.meetingYearFilter.value = "";
    state.meetingDmuFilter = "";
    elements.meetingDmuFilter.value = "";
    state.meetingDateFilter = "all";
    elements.meetingDateFilter.value = "all";
    state.meetingQuery = "";
    elements.meetingSearchInput.value = "";
    meetings = filteredMeetings();
    index = meetings.findIndex((meeting) => getMeetingId(meeting) === meetingId);
  }
  if (index >= 0) state.meetingCurrentPage = Math.floor(index / state.meetingPageSize) + 1;
}

function renderMeetings(): void {
  renderActiveMeetingFilterChips();
  const meetings = filteredMeetings();
  const total = meetings.length;
  const totalPages = Math.max(1, Math.ceil(total / state.meetingPageSize));
  state.meetingCurrentPage = Math.min(Math.max(state.meetingCurrentPage, 1), totalPages);
  const start = (state.meetingCurrentPage - 1) * state.meetingPageSize;
  const pageMeetings = meetings.slice(start, start + state.meetingPageSize);

  elements.visibleMeetingsCount.textContent = total > 0
    ? `${start + 1}-${start + pageMeetings.length} van ${total} zichtbaar`
    : "0 zichtbaar";
  elements.meetingsResultCount.textContent = `${total} vergadering(en)`;
  elements.meetingsTableBody.replaceChildren();

  const pageText = `Pagina ${state.meetingCurrentPage} van ${totalPages}`;
  elements.meetingPageInfoTop.textContent = pageText;
  elements.meetingPageInfoBottom.textContent = pageText;
  for (const button of [elements.previousMeetingTop, elements.previousMeetingBottom]) {
    button.disabled = state.meetingCurrentPage <= 1;
  }
  for (const button of [elements.nextMeetingTop, elements.nextMeetingBottom]) {
    button.disabled = state.meetingCurrentPage >= totalPages;
  }

  if (pageMeetings.length === 0) {
    const row = document.createElement("tr");
    const emptyText = state.meetingQuery.trim()
      ? "Geen vergaderingen gevonden voor deze zoekopdracht."
      : "Geen vergaderingen gevonden in de huidige public export.";
    const cell = createCell(emptyText);
    cell.colSpan = 5;
    row.appendChild(cell);
    elements.meetingsTableBody.appendChild(row);
    return;
  }

  for (const meeting of pageMeetings) {
    const meetingId = getMeetingId(meeting);
    const agendaIds = agendaItemIdsForMeeting(meetingId);
    const documentIdsForMeeting = linkedDocumentIdsForMeeting(meetingId);
    const bodyKind = getMeetingBodyKind(meeting);
    const row = document.createElement("tr");
    if (state.selectedMeetingId === meetingId) row.className = "is-selected";
    row.appendChild(createCell(formatDate(getMeetingDate(meeting))));
    const titleCell = document.createElement("td");
    const titleSpan = document.createElement("span");
    titleSpan.textContent = getMeetingTitle(meeting);
    const badge = document.createElement("span");
    badge.className = `badge badge--${bodyKind}`;
    badge.textContent = bodyKindLabel(bodyKind);
    titleCell.append(titleSpan, document.createTextNode(" "), badge);
    row.appendChild(titleCell);
    row.appendChild(createCell(text(agendaIds.length)));
    row.appendChild(createCell(text(documentIdsForMeeting.length)));
    const actions = document.createElement("td");
    const detailButton = document.createElement("button");
    detailButton.type = "button";
    detailButton.className = "secondary-button";
    detailButton.textContent = "Details";
    detailButton.addEventListener("click", () => selectMeeting(meeting, true));
    actions.appendChild(detailButton);
    row.appendChild(actions);
    elements.meetingsTableBody.appendChild(row);
  }
}

function renderMeetingDetail(meeting: MeetingRecord): void {
  const meetingId = getMeetingId(meeting);
  const agendaIds = agendaItemIdsForMeeting(meetingId);
  const documentIdsForMeeting = linkedDocumentIdsForMeeting(meetingId);
  elements.meetingDetail.hidden = false;
  elements.meetingDetailTitle.textContent = getMeetingTitle(meeting);
  elements.meetingDetailBody.replaceChildren();

  const grid = document.createElement("div");
  grid.className = "document-detail-grid meeting-detail-grid";
  const meta = document.createElement("dl");
  meta.className = "summary-list document-detail-meta";
  appendDefinition(meta, "Datum", formatDate(getMeetingDate(meeting)));
  appendDefinition(meta, "Vergadering ID", text(meetingId, unavailable("Geen vergadering-ID")));
  appendDefinition(meta, "Commissie", text(pick(meeting.dmu_name), unavailable()));
  appendDefinition(meta, "Locatie", text(pick(meeting.location), unavailable()));
  appendDefinition(meta, "Agendapunten", text(agendaIds.length));
  appendDefinition(meta, "Gekoppelde documenten", text(documentIdsForMeeting.length));
  grid.appendChild(meta);

  const intro = document.createElement("div");
  intro.className = "document-detail-actions";
  const meetingPortalUrl = pick(meeting.url);
  if (meetingPortalUrl.startsWith("https://") || meetingPortalUrl.startsWith("http://")) {
    const portalLink = document.createElement("a");
    portalLink.className = "primary-link";
    portalLink.href = meetingPortalUrl;
    portalLink.rel = "noopener noreferrer";
    portalLink.target = "_blank";
    portalLink.textContent = "Open vergadering in RIS";
    intro.appendChild(portalLink);
  } else {
    intro.appendChild(renderEmptyRelation("Meetingdetails blijven compact. Technische metadata staat onderaan achter de disclosure."));
  }
  grid.appendChild(intro);
  elements.meetingDetailBody.appendChild(grid);

  if (pick(meeting.description) && pick(meeting.description) !== getMeetingTitle(meeting)) {
    const description = document.createElement("p");
    description.className = "document-description";
    description.textContent = text(meeting.description);
    elements.meetingDetailBody.appendChild(description);
  }

  const sections = document.createElement("div");
  sections.className = "meeting-detail-sections";

  const agendaSection = document.createElement("section");
  agendaSection.className = "detail-section detail-section--wide";
  appendSectionHeading(agendaSection, "Agendapunten binnen deze vergadering");
  agendaSection.appendChild(createAgendaItemsTable(agendaIds));
  sections.appendChild(agendaSection);

  const documentsSection = document.createElement("section");
  documentsSection.className = "detail-section detail-section--wide";
  appendSectionHeading(documentsSection, "Gekoppelde documenten bij de vergadering");
  documentsSection.appendChild(createMeetingDocumentsTable(documentIdsForMeeting, "Geen gekoppelde documenten gevonden voor deze vergadering."));
  sections.appendChild(documentsSection);
  elements.meetingDetailBody.appendChild(sections);
}

function selectMeeting(meeting: MeetingRecord, scroll = true): void {
  state.selectedMeetingId = getMeetingId(meeting) || null;
  if (state.selectedMeetingId) ensureMeetingVisible(state.selectedMeetingId);
  renderMeetingDetail(meeting);
  renderMeetings();
  if (scroll) elements.meetingDetail.scrollIntoView({ block: "start", behavior: "smooth" });
}

function clearMeetingSelection(): void {
  state.selectedMeetingId = null;
  elements.meetingDetail.hidden = true;
  elements.meetingDetailTitle.textContent = "Vergaderdetails";
  elements.meetingDetailBody.replaceChildren();
  renderMeetings();
}

function getOrganizationId(record: OrganizationGroupRecord | OrganizationPersonRecord | OrganizationRoleRecord | OrganizationPositionRecord | OrganizationGroupMembershipRecord): string {
  return pick(record.id, record.source_id);
}

function roleCategory(position: OrganizationPositionRecord | OrganizationRoleRecord): string {
  return pick(position.role_category) || roleCategoryFromName(pick("role_name" in position ? position.role_name : position.name));
}

function roleCategoryFromName(roleName: string): string {
  const name = roleName.toLowerCase().trim();
  if (name.includes("burgemeester") || name === "voorzitter van de gemeenteraad") return "burgemeester";
  if (name.includes("griff") || name.includes("raadsadviseur") || name.includes("ambtelijk secretaris")) return "griffie";
  if (name.includes("fractievoorzitter")) return "fractievoorzitter";
  if (name.includes("raadslid") || name === "fractie raadslid" || name.includes("vicevoorzitter van de gemeenteraad")) return "raadslid";
  if (name.includes("commissie") || name.includes("rekenkamer")) return "commissielid";
  return "overig";
}

function roleCategoryLabel(category: string): string {
  const labels: Record<string, string> = {
    burgemeester: "Burgemeester / raadvoorzitter",
    griffie: "Griffie",
    fractievoorzitter: "Fractievoorzitter",
    raadslid: "Raadslid",
    commissielid: "Commissielid",
    overig: "Overig",
  };
  return labels[category] ?? category;
}

function displayRoleName(position: OrganizationPositionRecord): string {
  const category = roleCategory(position);
  const rawName = pick(position.role_name);
  if (category === "raadslid") return "Raadslid";
  if (category === "fractievoorzitter") return "Fractievoorzitter";
  if (category === "burgemeester") return rawName === "Burgemeester" ? "Burgemeester" : "Burgemeester / raadvoorzitter";
  if (category === "griffie") return rawName || "Griffie";
  if (category === "commissielid") return rawName || "Commissielid";
  return rawName || unavailable("Geen rolnaam");
}

function matchesRoleFilter(position: OrganizationPositionRecord, filter: string): boolean {
  if (!filter) return true;
  const category = roleCategory(position);
  if (filter === "raadslid") return category === "raadslid" || category === "fractievoorzitter";
  return category === filter;
}

function parseDateValue(value: unknown): Date | null {
  const dateText = pick(value);
  if (!dateText) return null;
  const date = new Date(`${dateText.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isCurrentOrganizationPosition(position: OrganizationPositionRecord): boolean {
  if (position.active === false) return false;
  const endDate = parseDateValue(position.end_date);
  if (endDate && endDate < new Date(new Date().toDateString())) return false;
  return true;
}

function normalizedGroupType(group: OrganizationGroupRecord | OrganizationGroupMembershipRecord): string {
  const type = pick("type" in group ? group.type : group.group_type).toLowerCase();
  if (type === "fractie" || type === "commissie" || type === "orgaan") return type;
  if (type.includes("bestuur") || type.includes("organisatie")) return "orgaan";
  return "overig";
}

function groupTypeLabel(type: string): string {
  const labels: Record<string, string> = { fractie: "Fracties", commissie: "Commissies", orgaan: "Organen", overig: "Overig of onbekend" };
  return labels[type] ?? type;
}

function personName(person: OrganizationPersonRecord | OrganizationPositionRecord | OrganizationGroupMembershipRecord | undefined): string {
  if (!person) return "-";
  return pick(
    "display_name" in person ? person.display_name : "",
    "person_display_name" in person ? person.person_display_name : "",
    ["first_name" in person ? person.first_name : "", "preposition" in person ? person.preposition : "", "last_name" in person ? person.last_name : ""].filter(Boolean).join(" "),
  ) || "-";
}

function personByPosition(position: OrganizationPositionRecord): OrganizationPersonRecord | undefined {
  const personId = pick(position.person_id);
  const personSourceId = pick(position.person_source_id);
  return state.data?.organizationPersons.find((person) => pick(person.id) === personId || pick(person.source_id) === personSourceId);
}

function ensurePersonGroupCaches(): void {
  if (derivedCaches.personGroupsByPersonId.size || derivedCaches.personGroupIdsByPersonId.size) return;
  for (const membership of state.data?.organizationGroupMemberships ?? []) {
    const keys = [pick(membership.person_id), pick(membership.person_source_id)].filter(Boolean);
    const groupName = pick(membership.group_name, membership.group_id);
    const groupIds = [pick(membership.group_id), pick(membership.group_source_id)].filter(Boolean);
    for (const key of keys) {
      const names = derivedCaches.personGroupsByPersonId.get(key) ?? [];
      if (groupName && !names.includes(groupName)) names.push(groupName);
      derivedCaches.personGroupsByPersonId.set(key, names);

      const ids = derivedCaches.personGroupIdsByPersonId.get(key) ?? [];
      for (const groupId of groupIds) if (groupId && !ids.includes(groupId)) ids.push(groupId);
      derivedCaches.personGroupIdsByPersonId.set(key, ids);
    }
  }
}

function groupNamesForPersonKeys(personId: string, personSourceId: string): string[] {
  ensurePersonGroupCaches();
  return uniqueValues([
    ...(personId ? derivedCaches.personGroupsByPersonId.get(personId) ?? [] : []),
    ...(personSourceId ? derivedCaches.personGroupsByPersonId.get(personSourceId) ?? [] : []),
  ]);
}

function groupIdsForPersonKeys(personId: string, personSourceId: string): string[] {
  ensurePersonGroupCaches();
  return uniqueValues([
    ...(personId ? derivedCaches.personGroupIdsByPersonId.get(personId) ?? [] : []),
    ...(personSourceId ? derivedCaches.personGroupIdsByPersonId.get(personSourceId) ?? [] : []),
  ]);
}

function groupNamesForPerson(position: OrganizationPositionRecord): string[] {
  return groupNamesForPersonKeys(pick(position.person_id), pick(position.person_source_id));
}

function formatNumber(value: unknown): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return "-";
  return new Intl.NumberFormat("nl-NL").format(number);
}

function formatRatioPercent(value: unknown): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return "-";
  const ratio = number <= 1 ? number : number / 100;
  return new Intl.NumberFormat("nl-NL", { style: "percent", maximumFractionDigits: 1 }).format(ratio);
}

function dashboardTotal(key: string, fallback = 0): number {
  const value = state.data?.dashboard?.totals?.[key];
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function dashboardLinkedDocuments(): number {
  const documents = state.data?.documents ?? [];
  const fallback = documents.filter((record) => relationLabelsForDocument(record).length > 0).length;
  return dashboardTotal("linked_documents", fallback);
}

function dashboardCoverageRatio(): number {
  const value = state.data?.dashboard?.coverage?.documents_with_any_meeting_context_ratio;
  if (Number.isFinite(Number(value))) return Number(value);
  const documents = state.data?.documents.length ?? 0;
  return documents ? dashboardLinkedDocuments() / documents : 0;
}

function statusLabelForFreshness(status: string): string {
  switch (status) {
    case "fresh": return "Vers";
    case "aging": return "Veroudert";
    case "stale": return "Verouderd";
    default: return "Onbekend";
  }
}

function computeLiveFreshness(
  generatedAtRaw: unknown,
  fallback?: { status?: string; age_days?: number | null },
): { status: string; ageDays: number | null } {
  const raw = pick(generatedAtRaw);
  const parsedMs = raw ? Date.parse(raw) : Number.NaN;
  if (!Number.isNaN(parsedMs)) {
    const ageDays = Math.max(Math.floor((Date.now() - parsedMs) / 86_400_000), 0);
    const status = ageDays <= 2 ? "fresh" : ageDays <= 14 ? "aging" : "stale";
    return { status, ageDays };
  }
  return {
    status: fallback?.status ?? "unknown",
    ageDays: typeof fallback?.age_days === "number" ? fallback.age_days : null,
  };
}

function formatUnlinkedReason(reason: unknown): string {
  const code = pick(reason);
  switch (code) {
    case "public_document_from_non_public_college_or_internal_session":
      return "Openbaar B&W-/intern stuk (besloten collegevergadering)";
    case "standalone_registry_or_correspondence_document":
      return "Losstaand post-/kennisgevingsstuk zonder vergadering";
    case "no_exposed_relation_in_current_relation_exports":
      return "Geen koppeling in huidige relatie-export";
    case "near_current_or_future_meeting_relations_may_not_be_final_upstream":
      return "Recente of toekomstige vergadering (nog niet definitief)";
    case "missing_date_metadata_prevents_relation_window_classification":
      return "Datummetadata ontbreekt";
    default:
      return text(reason, "-");
  }
}

function dashboardYearData(source: DashboardYearCount[] | undefined, records: UnknownRecord[], ...dateKeys: string[]): DashboardYearCount[] {
  if (source && source.length > 0) return source;
  const counts = new Map<string, number>();
  for (const record of records) {
    let year = "";
    for (const key of dateKeys) {
      const value = pick(record[key]);
      if (value.length >= 4 && /^\d{4}/.test(value)) {
        year = value.slice(0, 4);
        break;
      }
    }
    if (year) counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([year, count]) => ({ year, count }));
}

function dashboardDocumentTypeData(source: DashboardDocumentTypeCount[] | undefined): DashboardDocumentTypeCount[] {
  if (source && source.length > 0) return source;
  const counts = new Map<string, number>();
  for (const documentRecord of state.data?.documents ?? []) {
    const label = pick(documentRecord.normalized_document_type_label, documentRecord.document_type, documentRecord.normalized_document_type, "Onbekend");
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "nl"))
    .slice(0, 12)
    .map(([document_type, count]) => ({ document_type, count }));
}

function dashboardSizeBucketData(source: DashboardSizeBucketCount[] | undefined): DashboardSizeBucketCount[] {
  if (source && source.length > 0) return source;
  const counts = new Map<string, number>([["Onbekend", 0], ["0-100 KB", 0], ["100 KB-1 MB", 0], ["1-5 MB", 0], ["> 5 MB", 0]]);
  for (const documentRecord of state.data?.documents ?? []) {
    const size = getDocumentSize(documentRecord);
    if (!Number.isFinite(Number(size))) {
      counts.set("Onbekend", (counts.get("Onbekend") ?? 0) + 1);
    } else if (Number(size) < 100 * 1024) {
      counts.set("0-100 KB", (counts.get("0-100 KB") ?? 0) + 1);
    } else if (Number(size) < 1024 * 1024) {
      counts.set("100 KB-1 MB", (counts.get("100 KB-1 MB") ?? 0) + 1);
    } else if (Number(size) < 5 * 1024 * 1024) {
      counts.set("1-5 MB", (counts.get("1-5 MB") ?? 0) + 1);
    } else {
      counts.set("> 5 MB", (counts.get("> 5 MB") ?? 0) + 1);
    }
  }
  return [...counts.entries()].map(([bucket, count]) => ({ bucket, count }));
}

function documentSizeSummaryFallback(): { knownCount: number; unknownCount: number; averageBytes: number } {
  const documents = state.data?.documents ?? [];
  const sizes = documents
    .map((record) => Number(getDocumentSize(record)))
    .filter((value) => Number.isFinite(value) && value >= 0);
  const total = sizes.reduce((sum, value) => sum + value, 0);
  return {
    knownCount: sizes.length,
    unknownCount: Math.max(documents.length - sizes.length, 0),
    averageBytes: sizes.length > 0 ? Math.round(total / sizes.length) : 0,
  };
}

function dashboardDocumentSizeSummary(): { knownCount: number; unknownCount: number; averageBytes: number } {
  const fallback = documentSizeSummaryFallback();
  const summary = state.data?.dashboard?.document_file_size;
  const knownCount = Number(summary?.known_count);
  const unknownCount = Number(summary?.unknown_count);
  const averageBytes = Number(summary?.average_bytes);
  return {
    knownCount: Number.isFinite(knownCount) && (knownCount > 0 || fallback.knownCount === 0) ? knownCount : fallback.knownCount,
    unknownCount: Number.isFinite(unknownCount) && (knownCount > 0 || fallback.knownCount === 0) ? unknownCount : fallback.unknownCount,
    averageBytes: Number.isFinite(averageBytes) && averageBytes > 0 ? averageBytes : fallback.averageBytes,
  };
}

function relationRecordCount(): number {
  return (state.data?.meetingDocumentRelations.length ?? 0) + (state.data?.meetingItemDocumentRelations.length ?? 0);
}

function meetingYearLookup(): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const meeting of state.data?.meetings ?? []) {
    const dateValue = pick(meeting.date, meeting.start_date, meeting.publication_date);
    const year = dateValue.length >= 4 && /^\d{4}/.test(dateValue) ? dateValue.slice(0, 4) : "";
    if (!year) continue;
    for (const identifier of [pick(meeting.id), pick(meeting.source_id)]) {
      if (identifier) lookup.set(identifier, year);
    }
  }
  return lookup;
}

function dashboardMeetingItemsByYear(source: DashboardYearCount[] | undefined): DashboardYearCount[] {
  if (source && source.length > 0) return source;
  const lookup = meetingYearLookup();
  const counts = new Map<string, number>();
  for (const item of state.data?.agendaItems ?? []) {
    const direct = pick(item.meeting_date, item.date, item.created_at);
    let year = direct.length >= 4 && /^\d{4}/.test(direct) ? direct.slice(0, 4) : "";
    if (!year) year = lookup.get(pick(item.meeting_id)) ?? lookup.get(pick(item.meeting_source_id)) ?? "";
    if (year) counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([year, count]) => ({ year, count }));
}

function clearElement(element: HTMLElement): void {
  element.replaceChildren();
}

function appendDashboardCard(label: string, value: string, description: string): void {
  const card = document.createElement("article");
  card.className = "summary-card dashboard-card";
  const heading = document.createElement("h3");
  heading.textContent = label;
  const number = document.createElement("p");
  number.className = "summary-card__number";
  number.textContent = value;
  const textElement = document.createElement("p");
  textElement.className = "muted";
  textElement.textContent = description;
  card.append(heading, number, textElement);
  elements.dashboardSummaryCards.appendChild(card);
}

function renderBarChart(
  title: string,
  description: string,
  items: { label: string; value: number; displayValue?: string }[],
  maxOverride?: number,
): HTMLElement {
  const section = document.createElement("section");
  section.className = "dashboard-chart";
  const heading = document.createElement("h3");
  heading.textContent = title;
  const descriptionElement = document.createElement("p");
  descriptionElement.className = "muted";
  descriptionElement.textContent = description;
  const list = document.createElement("div");
  list.className = "dashboard-bars";
  list.setAttribute("role", "list");
  list.setAttribute("aria-label", title);
  const computedMax = Math.max(...items.map((item) => item.value), 0);
  const maxValue = maxOverride !== undefined ? Math.max(maxOverride, computedMax) : computedMax;
  if (items.length === 0 || maxValue === 0) {
    list.appendChild(renderEmptyRelation("Geen dashboarddata beschikbaar voor deze grafiek."));
  } else {
    for (const item of items) {
      const row = document.createElement("div");
      row.className = "dashboard-bar-row";
      row.setAttribute("role", "listitem");
      const meta = document.createElement("div");
      meta.className = "dashboard-bar-meta";
      const label = document.createElement("span");
      label.textContent = item.label;
      label.title = item.label;
      const value = document.createElement("strong");
      value.textContent = item.displayValue ?? formatNumber(item.value);
      meta.append(label, value);
      const track = document.createElement("div");
      track.className = "dashboard-bar-track";
      const fill = document.createElement("span");
      fill.className = "dashboard-bar-fill";
      fill.style.width = `${item.value > 0 ? Math.max((item.value / maxValue) * 100, 2) : 0}%`;
      track.appendChild(fill);
      row.append(meta, track);
      list.appendChild(row);
    }
  }
  section.append(heading, descriptionElement, list);
  return section;
}

interface UnlinkedFindingRow {
  publication_date?: string | null;
  meeting_date?: string | null;
  title?: string | null;
  document_type?: string | null;
  suspected_reason?: string | null;
}

interface UnlinkedFindingsReport {
  findings?: UnlinkedFindingRow[];
}

interface EmptyMeetingFindingRow {
  date?: string | null;
  title?: string | null;
  dmu_name?: string | null;
}

interface EmptyMeetingsReport {
  findings?: EmptyMeetingFindingRow[];
}

interface HarvestRunRow extends UnknownRecord {
  id?: string | null;
  mode?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
  documents_seen?: number | null;
  documents_normalized?: number | null;
  meetings_seen?: number | null;
  agenda_items_seen?: number | null;
  quality_issues_detected?: number | null;
  status?: string | null;
}

function formatRunDuration(startedAt: unknown, finishedAt: unknown): string {
  const startMs = Date.parse(pick(startedAt));
  const endMs = Date.parse(pick(finishedAt));
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return "-";
  const totalSec = Math.round((endMs - startMs) / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${secs}s`;
}

function renderTableFallbackRow(tbody: HTMLElement, colSpan: number, message: string): void {
  tbody.replaceChildren();
  const row = document.createElement("tr");
  const cell = createCell(message);
  cell.colSpan = colSpan;
  row.appendChild(cell);
  tbody.appendChild(row);
}

async function renderFindingTables(): Promise<void> {
  const unlinkedBody = elements.unlinkedDocumentsBody;
  const meetingsBody = elements.meetingsWithoutDocumentsBody;
  const runsBody = elements.harvestRunsBody;
  const v = datasetVersionToken(state.data?.latest);
  try {
    const unlinkedResponse = await fetch(withVersionParam(`${DATA_BASE}/quality/unlinked_documents.json`, v));
    if (unlinkedResponse.ok) {
      const unlinkedReport = (await unlinkedResponse.json()) as UnlinkedFindingsReport;
      const findings = Array.isArray(unlinkedReport.findings) ? unlinkedReport.findings : [];
      unlinkedBody.replaceChildren();
      if (findings.length > 0) {
        for (const finding of findings.slice(0, 50)) {
          const row = document.createElement("tr");
          row.appendChild(createCell(formatDate(finding.publication_date ?? finding.meeting_date)));
          row.appendChild(createCell(text(finding.title, "-")));
          row.appendChild(createCell(text(finding.document_type, "-")));
          row.appendChild(createCell(formatUnlinkedReason(finding.suspected_reason)));
          unlinkedBody.appendChild(row);
        }
      } else {
        renderTableFallbackRow(unlinkedBody, 4, "Geen niet-gekoppelde documenten gevonden.");
      }
    } else {
      renderTableFallbackRow(unlinkedBody, 4, "Rapport nog niet beschikbaar in deze export.");
    }

    const meetingsResponse = await fetch(withVersionParam(`${DATA_BASE}/quality/meetings_without_documents.json`, v));
    if (meetingsResponse.ok) {
      const meetingsReport = (await meetingsResponse.json()) as EmptyMeetingsReport;
      const findings = Array.isArray(meetingsReport.findings) ? meetingsReport.findings : [];
      meetingsBody.replaceChildren();
      if (findings.length > 0) {
        for (const finding of findings.slice(0, 50)) {
          const row = document.createElement("tr");
          row.appendChild(createCell(formatDate(finding.date)));
          row.appendChild(createCell(text(finding.title, "-")));
          row.appendChild(createCell(text(finding.dmu_name, "-")));
          meetingsBody.appendChild(row);
        }
      } else {
        renderTableFallbackRow(meetingsBody, 3, "Geen vergaderingen zonder documenten gevonden.");
      }
    } else {
      renderTableFallbackRow(meetingsBody, 3, "Rapport nog niet beschikbaar in deze export.");
    }

    const runsResponse = await fetch(withVersionParam(`${DATA_BASE}/harvest_runs.jsonl`, v));
    if (runsResponse.ok) {
      const runs = parseJsonl<HarvestRunRow>(await runsResponse.text(), "harvest_runs.jsonl")
        .sort((a, b) => pick(b.started_at).localeCompare(pick(a.started_at)))
        .slice(0, 10);
      runsBody.replaceChildren();
      if (runs.length > 0) {
        for (const run of runs) {
          const row = document.createElement("tr");
          row.appendChild(createCell(formatDateTime(run.started_at)));
          row.appendChild(createCell(text(run.mode, "-")));
          row.appendChild(createCell(formatRunDuration(run.started_at, run.finished_at)));
          row.appendChild(createCell(formatNumber(run.documents_seen ?? run.documents_normalized)));
          row.appendChild(createCell(formatNumber(run.meetings_seen)));
          row.appendChild(createCell(formatNumber(run.agenda_items_seen)));
          const rawStatus = pick(run.status);
          const issues = Number(run.quality_issues_detected ?? 0);
          const statusText =
            rawStatus === "success"
              ? issues > 0
                ? `Geslaagd (${issues} bevindingen)`
                : "Geslaagd"
              : text(rawStatus, "-");
          row.appendChild(createCell(statusText));
          runsBody.appendChild(row);
        }
      } else {
        renderTableFallbackRow(runsBody, 7, "Geen harvest-runs gevonden in harvest_runs.jsonl.");
      }
    } else {
      renderTableFallbackRow(runsBody, 7, "Harvest-runs nog niet beschikbaar in deze export.");
    }
  } catch (error) {
    console.error("Failed to render finding tables", error);
    renderTableFallbackRow(unlinkedBody, 4, "Kon rapport niet laden.");
    renderTableFallbackRow(meetingsBody, 3, "Kon rapport niet laden.");
    renderTableFallbackRow(runsBody, 7, "Kon harvest-runs niet laden.");
  }
}

function computeLinkageCoverageByYear(documents: DocumentRecord[]): {
  label: string;
  value: number;
  displayValue: string;
}[] {
  const byYear = new Map<string, { total: number; linked: number }>();
  for (const doc of documents) {
    const year = extractIsoYear(getDocumentDate(doc));
    if (!year) continue;
    const entry = byYear.get(year) ?? { total: 0, linked: 0 };
    entry.total += 1;
    if (relationLabelsForDocument(doc).length > 0) entry.linked += 1;
    byYear.set(year, entry);
  }
  return [...byYear.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([year, stats]) => {
      const ratio = stats.total > 0 ? stats.linked / stats.total : 0;
      return {
        label: year,
        value: Math.round(ratio * 1000) / 10,
        displayValue: `${formatRatioPercent(ratio)} (${formatNumber(stats.linked)}/${formatNumber(stats.total)})`,
      };
    });
}

function computeMetadataCompletenessItems(
  data: PublicDataSet,
  sizeSummary: { knownCount: number; unknownCount: number },
): { label: string; value: number; displayValue: string }[] {
  const docCount = data.documents.length;
  const specificTypeCount = data.documents.filter((doc) => {
    const src = foldDiacritics(pick(doc.document_type));
    const compact = getCompactType(doc);
    return (Boolean(src) && src !== "overig" && src !== "onbekend") || (!isUnknownType(compact) && compact !== "other");
  }).length;
  const specificTypeRatio = docCount > 0 ? specificTypeCount / docCount : 0;

  const totalForSize = sizeSummary.knownCount + sizeSummary.unknownCount;
  const sizeRatio = totalForSize > 0 ? sizeSummary.knownCount / totalForSize : 0;

  const heldMeetings = data.meetings.filter((meeting) => !isFutureMeeting(meeting));
  const heldWithAgenda = heldMeetings.filter(
    (meeting) => agendaItemIdsForMeeting(getMeetingId(meeting)).length > 0,
  ).length;
  const agendaRatio = heldMeetings.length > 0 ? heldWithAgenda / heldMeetings.length : 0;

  const meetingDocRels = data.meetingDocumentRelations;
  const itemDocRels = data.meetingItemDocumentRelations;
  const totalRels = meetingDocRels.length + itemDocRels.length;
  let validRels = 0;
  for (const rel of meetingDocRels) {
    const mId = pick(rel.meeting_id, rel.meeting_source_id);
    const dId = pick(rel.document_id, rel.document_source_id);
    if (state.indexes?.meetingsById.has(mId) && state.indexes?.documentsById.has(dId)) validRels += 1;
  }
  for (const rel of itemDocRels) {
    const iId = pick(rel.meeting_item_id, rel.meeting_item_source_id);
    const dId = pick(rel.document_id, rel.document_source_id);
    if (state.indexes?.agendaItemsById.has(iId) && state.indexes?.documentsById.has(dId)) validRels += 1;
  }
  const relIntegrityRatio = totalRels > 0 ? validRels / totalRels : 1;

  return [
    {
      label: "Specifiek documenttype (niet Overig)",
      value: Math.round(specificTypeRatio * 1000) / 10,
      displayValue: formatRatioPercent(specificTypeRatio),
    },
    {
      label: "Bestandsgrootte bekend",
      value: Math.round(sizeRatio * 1000) / 10,
      displayValue: formatRatioPercent(sizeRatio),
    },
    {
      label: "Gehouden vergaderingen met agenda",
      value: Math.round(agendaRatio * 1000) / 10,
      displayValue: formatRatioPercent(agendaRatio),
    },
    {
      label: "Relatie-integriteit (geldige verwijzingen)",
      value: Math.round(relIntegrityRatio * 1000) / 10,
      displayValue: formatRatioPercent(relIntegrityRatio),
    },
  ];
}

function computeMeetingsByBodyLayer(meetings: MeetingRecord[]): { label: string; value: number }[] {
  const counts = { raad: 0, commissie: 0, college: 0, overig: 0 };
  for (const meeting of meetings) {
    const kind = getMeetingBodyKind(meeting);
    counts[kind] += 1;
  }
  const items = [
    { label: "Gemeenteraad", value: counts.raad },
    { label: "Commissies", value: counts.commissie },
    { label: "College B&W", value: counts.college },
  ];
  if (counts.overig > 0) items.push({ label: "Overig", value: counts.overig });
  return items;
}

function renderDashboard(): void {
  const data = state.data;
  if (!data) return;
  const dashboard = data.dashboard;
  const totals = dashboard?.totals ?? {};
  const documents = dashboardTotal("documents", data.documents.length);
  const linkedDocuments = dashboardLinkedDocuments();
  const coverageRatio = dashboardCoverageRatio();
  const liveFreshness = computeLiveFreshness(
    data.latest?.generated_at ?? dashboard?.dataset_generated_at ?? dashboard?.freshness?.generated_at,
    dashboard?.freshness,
  );
  const freshnessStatus = liveFreshness.status;
  const ageDays = liveFreshness.ageDays;
  elements.dashboardFreshness.textContent = `${statusLabelForFreshness(freshnessStatus)}${typeof ageDays === "number" ? `, ${ageDays} dagen oud` : ""}`;
  elements.dashboardExplanation.textContent = "Het dashboard is gebaseerd op gegenereerde statische JSON en JSONL exports. Het telt publieke metadata, relaties en organisatie-aantallen, zonder PDF-inhoud, persoonsranking of politieke analyse.";

  clearElement(elements.dashboardSummaryCards);
  appendDashboardCard("Documenten", formatNumber(documents), "Alle gepubliceerde documentmetadata in documents.jsonl.");
  appendDashboardCard("Gekoppelde documenten", formatNumber(linkedDocuments), `${formatRatioPercent(coverageRatio)} van alle documenten heeft een match met de huidige relatie-export.`);
  appendDashboardCard("Vergaderingen", formatNumber(dashboardTotal("meetings", data.meetings.length)), "Publieke vergaderingen in de huidige export.");
  appendDashboardCard("Agendapunten", formatNumber(dashboardTotal("meeting_items", data.agendaItems.length)), "Agenda-items die aan vergaderingen zijn gekoppeld.");
  const sizeSummary = dashboardDocumentSizeSummary();
  appendDashboardCard("Documentgrootte bekend", formatNumber(sizeSummary.knownCount), `Gemiddeld ${formatBytes(sizeSummary.averageBytes)} per bekend bestand, ${formatNumber(sizeSummary.unknownCount)} onbekend.`);
  appendDashboardCard("Relatierecords", formatNumber(relationRecordCount()), "Aantal document-koppelingen vanuit vergaderingen en agendapunten.");
  appendDashboardCard("Organisatie", formatNumber(totals.organization_positions ?? data.organizationPositions.length), "Alleen aggregate aantallen voor personen, rollen, groepen en posities.");

  const documentsByYear = dashboardYearData(dashboard?.documents_by_year, data.documents, "publication_datetime", "date_published", "publication_date", "document_date", "date", "retrieved_at");
  const documentsByType = dashboardDocumentTypeData(dashboard?.documents_by_type);
  const documentsBySize = dashboardSizeBucketData(dashboard?.documents_by_size_bucket);
  const coverageByYear = computeLinkageCoverageByYear(data.documents);
  const completenessItems = computeMetadataCompletenessItems(data, sizeSummary);
  const meetingsByLayer = computeMeetingsByBodyLayer(data.meetings);

  clearElement(elements.dashboardCharts);
  elements.dashboardCharts.append(
    renderBarChart(
      "Koppelingsdekking per jaar (%)",
      "Aandeel documenten met een openbare vergader- of agendakoppeling (vóór 2023 drukken B&W-stukken het gemiddelde).",
      coverageByYear,
      100,
    ),
    renderBarChart(
      "Metadata-volledigheid (%)",
      "Dekking van specifieke documenttypen, bestandsgroottes, agenda's en referentiële integriteit.",
      completenessItems,
      100,
    ),
    renderBarChart(
      "Vergaderingen per bestuurslaag",
      "Verdeling van openbare vergaderingen over gemeenteraad, commissies en college B&W.",
      meetingsByLayer,
    ),
    renderBarChart(
      "Documenten per jaar",
      "Verdeling van documentmetadata over publicatie- of documentjaar.",
      documentsByYear.map((item) => ({ label: text(item.year), value: Number(item.count) || 0 })),
    ),
    renderBarChart(
      "Top documenttypen",
      "Meest voorkomende typen in de publieke documentexport.",
      documentsByType.map((item) => ({ label: text(item.document_type), value: Number(item.count) || 0 })),
    ),
    renderBarChart(
      "Documentgrootte",
      "Verdeling op basis van bekende file-size metadata, onbekend blijft zichtbaar.",
      documentsBySize.map((item) => ({ label: text(item.bucket), value: Number(item.count) || 0 })),
    ),
  );

  const versionKey = datasetVersionToken(data.latest) || "__default__";
  if (state.findingTablesLoadedVersion !== versionKey) {
    state.findingTablesLoadedVersion = versionKey;
    void renderFindingTables();
  }
}

function renderSummaryCard(label: string, value: number, description: string): HTMLElement {
  const card = document.createElement("article");
  card.className = "summary-card";
  const heading = document.createElement("h3");
  heading.textContent = label;
  const number = document.createElement("p");
  number.className = "summary-card__number";
  number.textContent = text(value);
  const body = document.createElement("p");
  body.className = "muted";
  body.textContent = description;
  card.append(heading, number, body);
  return card;
}

interface OrganizationPersonRow {
  personKey: string;
  displayName: string;
  email: string;
  groupNames: string[];
  groupIds: string[];
  positions: OrganizationPositionRecord[];
  currentPositions: OrganizationPositionRecord[];
  active: boolean;
}

function syncOrganizationFilterOptions(groups: OrganizationGroupRecord[]): void {
  const groupTypeOptions: [string, string][] = [
    ["fractie", "Fracties"],
    ["commissie", "Commissies"],
    ["orgaan", "Organen"],
    ["overig", "Overig"],
    ["", "Alle typen"],
  ];
  const currentGroupType = state.organizationGroupTypeFilter;
  elements.organizationGroupTypeFilter.replaceChildren(...groupTypeOptions.map(([value, label]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    return option;
  }));
  elements.organizationGroupTypeFilter.value = groupTypeOptions.some(([value]) => value === currentGroupType) ? currentGroupType : "fractie";
  state.organizationGroupTypeFilter = elements.organizationGroupTypeFilter.value;

  const currentGroup = state.organizationGroupFilter;
  const options = groups
    .slice()
    .sort((a, b) => [normalizedGroupType(a), pick(a.name)].join(" ").localeCompare([normalizedGroupType(b), pick(b.name)].join(" "), "nl"));
  elements.organizationGroupFilter.replaceChildren();
  const allOption = document.createElement("option");
  allOption.value = "";
  allOption.textContent = "Alle groepen";
  elements.organizationGroupFilter.appendChild(allOption);
  for (const group of options) {
    const option = document.createElement("option");
    option.value = pick(group.id, group.source_id);
    option.textContent = `${pick(group.name, getOrganizationId(group))} (${groupTypeLabel(normalizedGroupType(group)).toLowerCase()})`;
    elements.organizationGroupFilter.appendChild(option);
  }
  elements.organizationGroupFilter.value = options.some((group) => [pick(group.id), pick(group.source_id)].includes(currentGroup)) ? currentGroup : "";
  state.organizationGroupFilter = elements.organizationGroupFilter.value;
}

function renderOrganization(): void {
  const groups = state.data?.organizationGroups ?? [];
  const persons = state.data?.organizationPersons ?? [];
  const roles = state.data?.organizationRoles ?? [];
  const positions = state.data?.organizationPositions ?? [];
  const memberships = state.data?.organizationGroupMemberships ?? [];
  syncOrganizationFilterOptions(groups);

  const currentPositions = positions.filter(isCurrentOrganizationPosition);
  const activePersonKeys = new Set(currentPositions.map((position) => pick(position.person_id, position.person_source_id, position.person_display_name)).filter(Boolean));
  elements.organizationSummaryCount.textContent = `${currentPositions.length} actuele positie(s)`;
  elements.organizationSummaryCards.replaceChildren(
    renderSummaryCard("Fracties", groups.filter((group) => normalizedGroupType(group) === "fractie").length, "Primaire politieke groepen in de raad."),
    renderSummaryCard("Actieve personen", activePersonKeys.size, "Personen met minimaal een actuele positie."),
    renderSummaryCard("Rollen", roles.length, "Rollen uit de RIS API, samengevoegd tot leesbare categorieen."),
    renderSummaryCard("Historische posities", positions.length - currentPositions.length, "Niet-actuele positieperioden blijven opvraagbaar via het statusfilter."),
  );

  renderOrganizationGroups(groups, memberships);
  renderOrganizationPositions(positions);
}

function renderOrganizationGroups(groups: OrganizationGroupRecord[], memberships: OrganizationGroupMembershipRecord[]): void {
  elements.organizationGroupsList.replaceChildren();
  if (groups.length === 0) {
    elements.organizationGroupsList.appendChild(renderEmptyRelation("Geen organisatiegroepen gevonden. De maandelijkse organisatie-export is mogelijk nog niet uitgevoerd."));
    return;
  }
  const typeFilter = state.organizationGroupTypeFilter;
  const visibleGroups = groups
    .filter((group) => !typeFilter || normalizedGroupType(group) === typeFilter)
    .sort((a, b) => [normalizedGroupType(a), pick(a.name)].join(" ").localeCompare([normalizedGroupType(b), pick(b.name)].join(" "), "nl"));
  if (visibleGroups.length === 0) {
    elements.organizationGroupsList.appendChild(renderEmptyRelation("Geen groepen gevonden voor dit typefilter."));
    return;
  }
  const list = document.createElement("ul");
  list.className = "organization-compact-list";
  for (const group of visibleGroups) {
    const item = document.createElement("li");
    const groupId = pick(group.id, group.source_id);
    const title = document.createElement("strong");
    title.textContent = pick(group.name) || getOrganizationId(group);
    const memberCount = memberships.filter((membership) => pick(membership.group_id) === pick(group.id) || pick(membership.group_source_id) === pick(group.source_id)).length;
    const meta = document.createElement("span");
    meta.className = "muted";
    meta.textContent = ` ${groupTypeLabel(normalizedGroupType(group)).replace(/s$/, "").toLowerCase()} · ${memberCount} gekoppelde persoon/personen`;
    item.append(title, meta);

    const crossLinks = document.createElement("span");
    crossLinks.className = "org-cross-links";
    const instrumentIds = groupId ? state.attributionIndex?.documentIdsByGroupId.get(groupId) ?? [] : [];
    if (instrumentIds.length > 0) {
      const docsBtn = document.createElement("button");
      docsBtn.type = "button";
      docsBtn.className = "link-button";
      docsBtn.textContent = "Bekijk vermelde moties/vragen →";
      docsBtn.addEventListener("click", () => {
        resetDocumentFilters();
        state.documentPartyFilter = groupId;
        elements.partyFilter.value = groupId;
        applyFilters();
        setActiveView("documents", true, true);
      });
      crossLinks.appendChild(docsBtn);
    }

    const matchedDmu = groupId ? state.attributionIndex?.dmuNameByGroupId.get(groupId) : "";
    const meetingCount = groupId ? state.attributionIndex?.meetingCountByGroupId.get(groupId) ?? 0 : 0;
    if (matchedDmu && meetingCount > 0) {
      const meetBtn = document.createElement("button");
      meetBtn.type = "button";
      meetBtn.className = "link-button";
      meetBtn.textContent = `Bekijk ${meetingCount} vergaderingen`;
      meetBtn.addEventListener("click", () => {
        state.meetingQuery = "";
        elements.meetingSearchInput.value = "";
        state.meetingScopeFilter = "all";
        elements.meetingScopeFilter.value = "all";
        state.meetingYearFilter = "";
        elements.meetingYearFilter.value = "";
        state.meetingDateFilter = "all";
        elements.meetingDateFilter.value = "all";
        state.meetingDmuFilter = matchedDmu;
        elements.meetingDmuFilter.value = matchedDmu;
        state.meetingCurrentPage = 1;
        setActiveView("meetings", true, true);
        renderMeetings();
      });
      crossLinks.appendChild(meetBtn);
    }
    if (crossLinks.childElementCount > 0) item.appendChild(crossLinks);

    list.appendChild(item);
  }
  elements.organizationGroupsList.appendChild(list);
}

function buildOrganizationPersonRows(positions: OrganizationPositionRecord[]): OrganizationPersonRow[] {
  const rows = new Map<string, OrganizationPersonRow>();
  for (const position of positions) {
    const person = personByPosition(position);
    const personKey = pick(position.person_id, position.person_source_id, position.person_display_name);
    if (!personKey) continue;
    const personId = pick(position.person_id, person?.id);
    const personSourceId = pick(position.person_source_id, person?.source_id);
    const existing = rows.get(personKey);
    const row = existing ?? {
      personKey,
      displayName: personName(position) || personName(person),
      email: pick(person?.email),
      groupNames: groupNamesForPersonKeys(personId, personSourceId),
      groupIds: groupIdsForPersonKeys(personId, personSourceId),
      positions: [],
      currentPositions: [],
      active: false,
    };
    row.positions.push(position);
    if (isCurrentOrganizationPosition(position)) row.currentPositions.push(position);
    row.active = row.currentPositions.length > 0 || person?.active === true;
    if (!row.email) row.email = pick(person?.email);
    rows.set(personKey, row);
  }
  return [...rows.values()];
}

function dedupePositions(positions: OrganizationPositionRecord[]): OrganizationPositionRecord[] {
  const seen = new Set<string>();
  const result: OrganizationPositionRecord[] = [];
  for (const position of positions) {
    const key = [displayRoleName(position), roleCategory(position), pick(position.start_date), pick(position.end_date), isCurrentOrganizationPosition(position) ? "active" : "inactive"].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(position);
  }
  return result;
}

function roleSummaryForRow(row: OrganizationPersonRow): string {
  const positions = dedupePositions(row.currentPositions.length > 0 ? row.currentPositions : row.positions);
  const labels = uniqueValues(positions.map(displayRoleName));
  return labels.length > 0 ? labels.join(", ") : "-";
}

function dateRangeForRow(row: OrganizationPersonRow): string {
  const positions = dedupePositions(row.currentPositions.length > 0 ? row.currentPositions : row.positions);
  const starts = positions.map((position) => pick(position.start_date)).filter(Boolean).sort();
  const ends = positions.map((position) => pick(position.end_date)).filter(Boolean).sort();
  const start = starts[0] ? formatDate(starts[0]) : "-";
  const end = row.currentPositions.length > 0 ? "-" : (ends[ends.length - 1] ? formatDate(ends[ends.length - 1]) : "-");
  return `${start} tot ${end}`;
}

function rowPositionsForRoleFilter(row: OrganizationPersonRow, statusFilter: ViewerState["organizationStatusFilter"]): OrganizationPositionRecord[] {
  if (statusFilter === "active") return row.currentPositions;
  if (statusFilter === "inactive") return row.positions.filter((position) => !isCurrentOrganizationPosition(position));
  return row.positions;
}

function rowMatchesRoleFilter(row: OrganizationPersonRow, roleFilter: string, statusFilter: ViewerState["organizationStatusFilter"]): boolean {
  if (!roleFilter) return true;
  return rowPositionsForRoleFilter(row, statusFilter).some((position) => matchesRoleFilter(position, roleFilter));
}

function renderOrganizationPositions(positions: OrganizationPositionRecord[]): void {
  const roleFilter = state.organizationRoleFilter;
  const statusFilter = state.organizationStatusFilter;
  const groupFilter = state.organizationGroupFilter;
  const visibleRows = buildOrganizationPersonRows(positions)
    .filter((row) => statusFilter === "all" || (statusFilter === "active" ? row.currentPositions.length > 0 : row.currentPositions.length === 0))
    .filter((row) => rowMatchesRoleFilter(row, roleFilter, statusFilter))
    .filter((row) => !groupFilter || row.groupIds.includes(groupFilter))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, "nl"));
  elements.organizationPositionsBody.replaceChildren();
  if (visibleRows.length === 0) {
    const row = document.createElement("tr");
    const cell = createCell(positions.length === 0 ? "Geen organisatieposities gevonden in de huidige export." : "Geen personen gevonden voor deze filters.");
    cell.colSpan = 6;
    row.appendChild(cell);
    elements.organizationPositionsBody.appendChild(row);
    return;
  }
  for (const personRow of visibleRows) {
    const row = document.createElement("tr");
    const nameCell = document.createElement("td");
    const nameStrong = document.createElement("span");
    nameStrong.textContent = personRow.displayName;
    nameCell.appendChild(nameStrong);

    const lookupKeys = personLookupKeys(personRow.personKey, personRow.displayName);
    let matchedPersonKey = "";
    let personDocCount = 0;
    for (const key of lookupKeys) {
      const ids = state.attributionIndex?.documentIdsByPersonKey.get(key) ?? [];
      if (ids.length > personDocCount) {
        personDocCount = ids.length;
        matchedPersonKey = key;
      }
    }
    if (personDocCount > 0 && matchedPersonKey) {
      const sub = document.createElement("span");
      sub.className = "org-person-sub";
      const personDocsBtn = document.createElement("button");
      personDocsBtn.type = "button";
      personDocsBtn.className = "link-button";
      personDocsBtn.textContent = "Bekijk vermelde vragen/moties →";
      personDocsBtn.addEventListener("click", () => {
        resetDocumentFilters();
        state.documentPersonFilter = matchedPersonKey;
        state.documentPersonLabel = personRow.displayName;
        applyFilters();
        setActiveView("documents", true, true);
      });
      sub.appendChild(personDocsBtn);
      nameCell.appendChild(sub);
    }
    row.appendChild(nameCell);
    row.appendChild(createCell(roleSummaryForRow(personRow)));
    row.appendChild(createCell(personRow.groupNames.length > 0 ? personRow.groupNames.join(", ") : "-"));
    row.appendChild(createCell(dateRangeForRow(personRow)));
    row.appendChild(createCell(personRow.currentPositions.length > 0 ? "Actief" : "Niet actief"));
    row.appendChild(createCell(text(personRow.email, "-")));
    elements.organizationPositionsBody.appendChild(row);
  }
}

function renderCrossSearchResults(
  rawQuery: string,
  container: HTMLElement,
  includeDocuments: boolean,
): void {
  const trimmed = rawQuery.trim();
  const tokens = tokenizeQuery(trimmed);
  if (tokens.length === 0) {
    container.hidden = true;
    container.replaceChildren();
    return;
  }

  container.replaceChildren();

  const matchedDocuments = includeDocuments
    ? sortDocuments(
        (state.data?.documents ?? []).filter((doc) => matchesSearchTokens(searchBlob(doc), tokens)),
      )
    : [];

  const matchedMeetings = (state.data?.meetings ?? [])
    .filter((meeting) => {
      if (includeDocuments && state.overviewScope === "raad-commissie" && getMeetingBodyKind(meeting) === "college") {
        return false;
      }
      return matchesSearchTokens(meetingSearchBlob(meeting), tokens);
    })
    .sort((a, b) => timestamp(getMeetingDate(b)) - timestamp(getMeetingDate(a)));

  const matchedGroups = (state.data?.organizationGroups ?? []).filter((group) =>
    matchesSearchTokens(foldDiacritics([pick(group.name), groupTypeLabel(normalizedGroupType(group))].join(" ")), tokens),
  );
  const matchedPersons = buildOrganizationPersonRows(state.data?.organizationPositions ?? []).filter((personRow) =>
    matchesSearchTokens(
      foldDiacritics([personRow.displayName, roleSummaryForRow(personRow), personRow.groupNames.join(" ")].join(" ")),
      tokens,
    ),
  );

  if (
    matchedDocuments.length === 0 &&
    matchedMeetings.length === 0 &&
    matchedGroups.length === 0 &&
    matchedPersons.length === 0
  ) {
    if (includeDocuments) {
      container.hidden = false;
      container.replaceChildren(renderEmptyRelation("Geen resultaten gevonden in documenten, vergaderingen of organisatie."));
    } else {
      container.hidden = true;
      container.replaceChildren();
    }
    return;
  }

  container.hidden = false;
  container.replaceChildren();

  if (includeDocuments && matchedDocuments.length > 0) {
    const groupEl = document.createElement("div");
    groupEl.className = "cross-search-group";
    const label = document.createElement("strong");
    label.className = "cross-search-group__label";
    label.textContent = `Documenten (${matchedDocuments.length}):`;
    const chips = document.createElement("div");
    chips.className = "cross-search-chips";
    for (const doc of matchedDocuments.slice(0, 6)) {
      const btn = createDocumentAction(doc, `${getDocumentTitle(doc)} (${formatDate(getDocumentDate(doc))})`, true);
      btn.className = "secondary-button compact-document-link";
      chips.appendChild(btn);
    }
    if (matchedDocuments.length > 6) {
      const moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "link-button";
      moreBtn.textContent = `Alle ${matchedDocuments.length} documenten bekijken →`;
      moreBtn.addEventListener("click", () => {
        elements.searchInput.value = trimmed;
        state.currentPage = 1;
        applyFilters();
        setActiveView("documents", true, true);
      });
      chips.appendChild(moreBtn);
    }
    groupEl.append(label, chips);
    container.appendChild(groupEl);
  }

  if (matchedMeetings.length > 0) {
    const groupEl = document.createElement("div");
    groupEl.className = "cross-search-group";
    const label = document.createElement("strong");
    label.className = "cross-search-group__label";
    label.textContent = `Vergaderingen (${matchedMeetings.length}):`;
    const chips = document.createElement("div");
    chips.className = "cross-search-chips";
    for (const meeting of matchedMeetings.slice(0, 4)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "secondary-button compact-document-link";
      btn.textContent = `${getMeetingTitle(meeting)} (${formatDate(getMeetingDate(meeting))})`;
      btn.addEventListener("click", () => {
        setActiveView("meetings", true, false);
        selectMeeting(meeting, true);
      });
      chips.appendChild(btn);
    }
    if (matchedMeetings.length > 4) {
      const moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "link-button";
      moreBtn.textContent = `Zoek in alle ${matchedMeetings.length} vergaderingen →`;
      moreBtn.addEventListener("click", () => {
        state.meetingQuery = trimmed;
        elements.meetingSearchInput.value = trimmed;
        state.meetingCurrentPage = 1;
        setActiveView("meetings", true, true);
        renderMeetings();
      });
      chips.appendChild(moreBtn);
    }
    groupEl.append(label, chips);
    container.appendChild(groupEl);
  }

  if (matchedGroups.length > 0 || matchedPersons.length > 0) {
    const groupEl = document.createElement("div");
    groupEl.className = "cross-search-group";
    const label = document.createElement("strong");
    label.className = "cross-search-group__label";
    label.textContent = `Fracties & personen (${matchedGroups.length + matchedPersons.length}):`;
    const chips = document.createElement("div");
    chips.className = "cross-search-chips";
    for (const orgGroup of matchedGroups.slice(0, 3)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "secondary-button compact-document-link";
      btn.textContent = `${pick(orgGroup.name)} (${groupTypeLabel(normalizedGroupType(orgGroup)).toLowerCase()})`;
      btn.addEventListener("click", () => {
        state.organizationGroupTypeFilter = normalizedGroupType(orgGroup);
        state.organizationGroupFilter = pick(orgGroup.id, orgGroup.source_id);
        state.organizationStatusFilter = "all";
        elements.organizationStatusFilter.value = "all";
        setActiveView("organization", true, true);
        renderOrganization();
      });
      chips.appendChild(btn);
    }
    for (const person of matchedPersons.slice(0, 3)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "secondary-button compact-document-link";
      btn.textContent = `${person.displayName} (${roleSummaryForRow(person)})`;
      btn.addEventListener("click", () => {
        state.organizationRoleFilter = "";
        elements.organizationRoleFilter.value = "";
        state.organizationGroupFilter = person.groupIds[0] ?? "";
        state.organizationStatusFilter = person.currentPositions.length > 0 ? "active" : "all";
        elements.organizationStatusFilter.value = state.organizationStatusFilter;
        setActiveView("organization", true, true);
        renderOrganization();
      });
      chips.appendChild(btn);
    }
    groupEl.append(label, chips);
    container.appendChild(groupEl);
  }
}

function isCollegeOnlyDocument(documentRecord: DocumentRecord): boolean {
  const sourceType = foldDiacritics(pick(documentRecord.document_type));
  if (sourceType.includes("intern") || sourceType.includes("collegevoorstel")) {
    const mIds = relatedMeetingIds(documentRecord);
    if (mIds.length === 0) return true;
    return mIds.every((mId) => getMeetingBodyKind(state.indexes?.meetingsById.get(mId)) === "college");
  }
  return false;
}

function renderOverview(): void {
  const data = state.data;
  if (!data) return;
  elements.overviewScopePill.textContent =
    state.overviewScope === "all" ? "Inclusief College B&W" : "Raad & commissies";
  renderCrossSearchResults(state.overviewQuery, elements.overviewSearchResults, true);

  const scopedMeetings = data.meetings.filter((m) =>
    state.overviewScope === "all" ? true : getMeetingBodyKind(m) !== "college",
  );
  const upcoming = scopedMeetings
    .filter((m) => isFutureMeeting(m))
    .sort((a, b) => timestamp(getMeetingDate(a)) - timestamp(getMeetingDate(b)))
    .slice(0, 3);
  const recentPast = scopedMeetings
    .filter((m) => !isFutureMeeting(m))
    .sort((a, b) => timestamp(getMeetingDate(b)) - timestamp(getMeetingDate(a)))
    .slice(0, Math.max(3 - upcoming.length, 3));
  const highlightedMeetings = [...upcoming, ...recentPast].slice(0, 3);

  elements.overviewMeetingsList.replaceChildren();
  if (highlightedMeetings.length === 0) {
    elements.overviewMeetingsList.appendChild(renderEmptyRelation("Geen vergaderingen gevonden."));
  } else {
    for (const meeting of highlightedMeetings) {
      const mId = getMeetingId(meeting);
      const bodyKind = getMeetingBodyKind(meeting);
      const article = document.createElement("article");
      article.className = "overview-meeting-card";

      const top = document.createElement("div");
      top.className = "overview-meeting-card__top";
      const dateSpan = document.createElement("span");
      dateSpan.className = "overview-meeting-card__date";
      dateSpan.textContent = formatDate(getMeetingDate(meeting));
      const badge = document.createElement("span");
      badge.className = `badge badge--${bodyKind}`;
      badge.textContent = bodyKindLabel(bodyKind);
      top.append(dateSpan, badge);

      const titleBtn = document.createElement("button");
      titleBtn.type = "button";
      titleBtn.className = "link-button overview-meeting-card__title";
      titleBtn.textContent = getMeetingTitle(meeting);
      titleBtn.addEventListener("click", () => {
        setActiveView("meetings", true, false);
        selectMeeting(meeting, true);
      });

      const meta = document.createElement("p");
      meta.className = "overview-meeting-card__meta";
      meta.textContent = [
        `${agendaItemIdsForMeeting(mId).length} agendapunten`,
        `${linkedDocumentIdsForMeeting(mId).length} documenten`,
      ].join(" · ");

      article.append(top, titleBtn, meta);
      elements.overviewMeetingsList.appendChild(article);
    }
  }

  const byNewest = (a: DocumentRecord, b: DocumentRecord) =>
    timestamp(getDocumentDate(b)) - timestamp(getDocumentDate(a));
  const scopedDocs = data.documents.filter((doc) =>
    state.overviewScope === "all" ? true : !isCollegeOnlyDocument(doc),
  );

  const proposalIds = scopedDocs
    .filter((doc) => {
      const kind = classifyInstrumentKind(doc);
      if (kind === "motion" || kind === "amendment" || kind === "question" || kind === "answer") {
        return false;
      }
      const cType = getCompactType(doc);
      return cType === "proposal" || cType === "decision" || cType === "raadsvoorstel" || cType === "raadsbesluit";
    })
    .sort(byNewest)
    .slice(0, 6)
    .map(primaryDocumentHashId);
  elements.overviewProposalsList.replaceChildren(
    createCompactStreamList(proposalIds, "Geen recente raadsvoorstellen of besluiten gevonden."),
  );

  const motionIds = scopedDocs
    .filter((doc) => {
      const kind = classifyInstrumentKind(doc);
      if (kind === "motion" || kind === "amendment") return true;
      const cType = getCompactType(doc);
      const sType = foldDiacritics(pick(doc.document_type));
      return cType === "motion" || cType === "amendment" || sType.includes("motie") || sType.includes("amendement");
    })
    .sort(byNewest)
    .slice(0, 6)
    .map(primaryDocumentHashId);
  elements.overviewMotionsList.replaceChildren(
    createCompactStreamList(motionIds, "Geen recente moties of amendementen gevonden."),
  );

  const questionIds = scopedDocs
    .filter((doc) => {
      const kind = classifyInstrumentKind(doc);
      return kind === "question" || kind === "answer";
    })
    .sort(byNewest)
    .slice(0, 6)
    .map(primaryDocumentHashId);
  elements.overviewQuestionsList.replaceChildren(
    createCompactStreamList(questionIds, "Geen recente raadsvragen gevonden."),
  );
}

function paramsForView(view: ActiveViewName): Record<string, string> {
  switch (view) {
    case "documents":
      return currentDocumentParams();
    case "overview":
      return {
        q: state.overviewQuery.trim(),
        scope: state.overviewScope === "all" ? "all" : "",
      };
    case "meetings":
      return {
        q: state.meetingQuery.trim(),
        scope: state.meetingScopeFilter !== "raad-commissie" ? state.meetingScopeFilter : "",
        year: state.meetingYearFilter,
        dmu: state.meetingDmuFilter,
        moment: state.meetingDateFilter !== "all" ? state.meetingDateFilter : "",
        id: state.selectedMeetingId ?? "",
      };
    case "organization":
      return {
        role: state.organizationRoleFilter,
        status: state.organizationStatusFilter !== "active" ? state.organizationStatusFilter : "",
        group: state.organizationGroupFilter,
        gtype: state.organizationGroupTypeFilter !== "fractie" ? state.organizationGroupTypeFilter : "",
      };
    case "dashboard":
    default:
      return {};
  }
}

function hashForActiveState(view: ActiveViewName): string {
  if (view === "documents") {
    return buildHashRoute("documents", paramsForView("documents"), state.selectedDocumentId ?? "");
  }
  return buildHashRoute(view, paramsForView(view));
}

function syncHashQueryState(): void {
  replaceHash(hashForActiveState(state.activeView));
}

function setActiveView(view: ActiveViewName, pushHash = false, scrollToView = false): void {
  state.activeView = view;
  elements.overviewView.hidden = view !== "overview";
  elements.dashboardView.hidden = view !== "dashboard";
  elements.documentsView.hidden = view !== "documents";
  elements.meetingsView.hidden = view !== "meetings";
  elements.organizationView.hidden = view !== "organization";
  document.body.dataset.view = view;
  elements.navOverview.classList.toggle("top-nav__link--active", view === "overview");
  elements.navDashboard.classList.toggle("top-nav__link--active", view === "dashboard");
  elements.navDocuments.classList.toggle("top-nav__link--active", view === "documents");
  elements.navMeetings.classList.toggle("top-nav__link--active", view === "meetings");
  elements.navOrganization.classList.toggle("top-nav__link--active", view === "organization");
  elements.navOverview.setAttribute("aria-current", view === "overview" ? "page" : "false");
  elements.navDashboard.setAttribute("aria-current", view === "dashboard" ? "page" : "false");
  elements.navDocuments.setAttribute("aria-current", view === "documents" ? "page" : "false");
  elements.navMeetings.setAttribute("aria-current", view === "meetings" ? "page" : "false");
  elements.navOrganization.setAttribute("aria-current", view === "organization" ? "page" : "false");

  if (pushHash) updateHashForView(view);
  if (scrollToView) {
    const target =
      view === "overview"
        ? elements.overviewView
        : view === "meetings"
          ? elements.meetingsView
          : view === "organization"
            ? elements.organizationView
            : view === "dashboard"
              ? elements.dashboardView
              : elements.documentsView;
    target.scrollIntoView({ block: "start", behavior: "smooth" });
  }
}

function updateHashForView(view: ActiveViewName): void {
  updateHash(hashForActiveState(view));
}

function viewFromHash(): ActiveViewName {
  if (window.location.hash === "#dashboard") return "dashboard";
  // Default to documents for empty hash or #documents
  return parseHashRoute(window.location.hash).view;
}

function applyHashState(scrollDocumentDetail = false): void {
  const parsed = parseHashRoute(window.location.hash);
  const view = viewFromHash();

  if (view === "documents") {
    if (Object.keys(parsed.params).length > 0) {
      elements.searchInput.value = parsed.params.q ?? "";
      elements.typeFilter.value = parsed.params.type ?? "";
      state.documentYearFilter = parsed.params.year ?? "";
      elements.yearFilter.value = state.documentYearFilter;
      state.documentOrganFilter = parsed.params.organ ?? "";
      elements.organFilter.value = state.documentOrganFilter;
      state.documentPartyFilter = parsed.params.party ?? "";
      elements.partyFilter.value = state.documentPartyFilter;
      state.documentOutcomeFilter = parsed.params.outcome ?? "";
      elements.outcomeFilter.value = state.documentOutcomeFilter;
      state.documentPersonFilter = parsed.params.person ?? "";
      state.currentPage = 1;
      applyFilters();
    }
    const documentId = parsed.legacyDocumentId || parsed.params.doc || documentIdFromHash();
    setActiveView("documents", false, false);
    if (documentId) {
      const documentRecord = findDocumentById(documentId);
      if (documentRecord) {
        ensureDocumentVisible(documentRecord);
        selectDocument(documentRecord, scrollDocumentDetail);
      }
    }
    return;
  }

  if (view === "overview") {
    if (Object.keys(parsed.params).length > 0) {
      state.overviewQuery = parsed.params.q ?? "";
      elements.overviewSearchInput.value = state.overviewQuery;
      if (parsed.params.scope === "all" || parsed.params.scope === "raad-commissie") {
        state.overviewScope = parsed.params.scope;
        elements.overviewScopeSelect.value = state.overviewScope;
      }
    }
    setActiveView("overview", false, false);
    renderOverview();
    return;
  }

  if (view === "meetings") {
    if (Object.keys(parsed.params).length > 0) {
      state.meetingQuery = parsed.params.q ?? "";
      elements.meetingSearchInput.value = state.meetingQuery;
      const scope = parsed.params.scope;
      if (scope === "all" || scope === "raad-commissie" || scope === "raad" || scope === "commissie" || scope === "college") {
        state.meetingScopeFilter = scope;
        elements.meetingScopeFilter.value = scope;
      }
      state.meetingYearFilter = parsed.params.year ?? "";
      elements.meetingYearFilter.value = state.meetingYearFilter;
      state.meetingDmuFilter = parsed.params.dmu ?? "";
      elements.meetingDmuFilter.value = state.meetingDmuFilter;
      const moment = parsed.params.moment;
      if (moment === "all" || moment === "past" || moment === "future") {
        state.meetingDateFilter = moment;
        elements.meetingDateFilter.value = moment;
      }
      state.meetingCurrentPage = 1;
    }
    setActiveView("meetings", false, false);
    renderMeetings();
    if (parsed.params.id) {
      const meeting = findMeetingById(parsed.params.id);
      if (meeting) selectMeeting(meeting, scrollDocumentDetail);
    }
    return;
  }

  if (view === "organization") {
    if (Object.keys(parsed.params).length > 0) {
      state.organizationRoleFilter = parsed.params.role ?? "";
      elements.organizationRoleFilter.value = state.organizationRoleFilter;
      const status = parsed.params.status;
      if (status === "active" || status === "inactive" || status === "all") {
        state.organizationStatusFilter = status;
        elements.organizationStatusFilter.value = status;
      }
      if (parsed.params.gtype !== undefined) {
        state.organizationGroupTypeFilter = parsed.params.gtype;
      }
      if (parsed.params.group !== undefined) {
        state.organizationGroupFilter = parsed.params.group;
      }
    }
    setActiveView("organization", false, false);
    renderOrganization();
    return;
  }

  setActiveView("dashboard", false, false);
  renderDashboard();
}

function attachEvents(): void {
  for (const formId of ["overview-controls", "viewer-controls", "meetings-controls"]) {
    document.getElementById(formId)?.addEventListener("submit", (event) => event.preventDefault());
  }
  elements.navOverview.addEventListener("click", (event) => {
    event.preventDefault();
    setActiveView("overview", true, false);
    renderOverview();
  });
  elements.navDashboard.addEventListener("click", (event) => {
    event.preventDefault();
    setActiveView("dashboard", true, false);
    renderDashboard();
  });
  elements.navDocuments.addEventListener("click", (event) => {
    event.preventDefault();
    setActiveView("documents", true, false);
  });
  elements.navMeetings.addEventListener("click", (event) => {
    event.preventDefault();
    setActiveView("meetings", true, false);
    renderMeetings();
  });
  elements.navOrganization.addEventListener("click", (event) => {
    event.preventDefault();
    setActiveView("organization", true, false);
    renderOrganization();
  });
  window.addEventListener("hashchange", () => applyHashState(true));

  elements.overviewSearchInput.addEventListener("input", () => {
    state.overviewQuery = elements.overviewSearchInput.value;
    renderOverview();
    syncHashQueryState();
  });
  elements.overviewScopeSelect.addEventListener("change", () => {
    state.overviewScope = elements.overviewScopeSelect.value as ViewerState["overviewScope"];
    renderOverview();
    syncHashQueryState();
  });
  elements.overviewMoreMeetings.addEventListener("click", () => {
    resetMeetingFilters();
    state.meetingScopeFilter = state.overviewScope === "all" ? "all" : "raad-commissie";
    elements.meetingScopeFilter.value = state.meetingScopeFilter;
    setActiveView("meetings", true, true);
    renderMeetings();
  });
  const openOverviewStreamInDocuments = (preferredCompactTypes: string[], fallbackQuery: string) => {
    resetDocumentFilters();
    const availableValues = new Set(Array.from(elements.typeFilter.options).map((opt) => opt.value));
    const matchedType = preferredCompactTypes.find((candidate) => availableValues.has(candidate)) ?? "";
    if (matchedType) {
      elements.typeFilter.value = matchedType;
    } else {
      elements.searchInput.value = fallbackQuery;
    }
    applyFilters();
    setActiveView("documents", true, true);
  };
  elements.overviewMoreProposals.addEventListener("click", () => {
    openOverviewStreamInDocuments(["proposal", "raadsvoorstel"], "raadsvoorstel");
  });
  elements.overviewMoreMotions.addEventListener("click", () => {
    openOverviewStreamInDocuments(["motion", "motie"], "motie");
  });
  elements.overviewMoreQuestions.addEventListener("click", () => {
    openOverviewStreamInDocuments(["question", "raadsvragen"], "vragen");
  });

  elements.toggleDocumentFilters.addEventListener("click", () => {
    const nextHidden = !elements.documentFiltersDrawer.hidden;
    elements.documentFiltersDrawer.hidden = nextHidden;
    elements.toggleDocumentFilters.setAttribute("aria-expanded", nextHidden ? "false" : "true");
    renderActiveDocumentFilterChips();
  });
  elements.toggleMeetingFilters.addEventListener("click", () => {
    const nextHidden = !elements.meetingFiltersDrawer.hidden;
    elements.meetingFiltersDrawer.hidden = nextHidden;
    elements.toggleMeetingFilters.setAttribute("aria-expanded", nextHidden ? "false" : "true");
    renderActiveMeetingFilterChips();
  });

  elements.searchInput.addEventListener("input", () => {
    state.currentPage = 1;
    applyFilters();
    syncHashQueryState();
  });
  elements.typeFilter.addEventListener("change", () => {
    state.currentPage = 1;
    applyFilters();
    syncHashQueryState();
  });
  elements.yearFilter.addEventListener("change", () => {
    state.documentYearFilter = elements.yearFilter.value;
    state.currentPage = 1;
    applyFilters();
    syncHashQueryState();
  });
  elements.organFilter.addEventListener("change", () => {
    state.documentOrganFilter = elements.organFilter.value;
    state.currentPage = 1;
    applyFilters();
    syncHashQueryState();
  });
  elements.partyFilter.addEventListener("change", () => {
    state.documentPartyFilter = elements.partyFilter.value;
    state.currentPage = 1;
    applyFilters();
    syncHashQueryState();
  });
  elements.outcomeFilter.addEventListener("change", () => {
    state.documentOutcomeFilter = elements.outcomeFilter.value;
    state.currentPage = 1;
    applyFilters();
    syncHashQueryState();
  });
  elements.sortSelect.addEventListener("change", () => { state.sortMode = elements.sortSelect.value; applyFilters(); });
  elements.pageSizeSelect.addEventListener("change", () => { state.pageSize = Number(elements.pageSizeSelect.value) || 50; state.currentPage = 1; applyFilters(); });
  elements.clearDocumentSelection.addEventListener("click", () => {
    clearDocumentSelection();
    syncHashQueryState();
  });
  elements.clearMeetingSelection.addEventListener("click", () => {
    clearMeetingSelection();
    syncHashQueryState();
  });
  elements.meetingSearchInput.addEventListener("input", () => {
    state.meetingQuery = elements.meetingSearchInput.value;
    state.meetingCurrentPage = 1;
    renderMeetings();
    syncHashQueryState();
  });
  elements.meetingScopeFilter.addEventListener("change", () => {
    state.meetingScopeFilter = elements.meetingScopeFilter.value as ViewerState["meetingScopeFilter"];
    state.meetingCurrentPage = 1;
    renderMeetings();
    syncHashQueryState();
  });
  elements.meetingYearFilter.addEventListener("change", () => {
    state.meetingYearFilter = elements.meetingYearFilter.value;
    state.meetingCurrentPage = 1;
    renderMeetings();
    syncHashQueryState();
  });
  elements.meetingDmuFilter.addEventListener("change", () => {
    state.meetingDmuFilter = elements.meetingDmuFilter.value;
    state.meetingCurrentPage = 1;
    renderMeetings();
    syncHashQueryState();
  });
  elements.meetingDateFilter.addEventListener("change", () => {
    state.meetingDateFilter = elements.meetingDateFilter.value as ViewerState["meetingDateFilter"];
    state.meetingCurrentPage = 1;
    renderMeetings();
    syncHashQueryState();
  });
  elements.meetingSortSelect.addEventListener("change", () => {
    state.meetingSortMode = elements.meetingSortSelect.value as ViewerState["meetingSortMode"];
    state.meetingCurrentPage = 1;
    renderMeetings();
  });
  elements.meetingPageSizeSelect.addEventListener("change", () => {
    state.meetingPageSize = Number(elements.meetingPageSizeSelect.value) || 25;
    state.meetingCurrentPage = 1;
    renderMeetings();
  });
  elements.organizationRoleFilter.addEventListener("change", () => {
    state.organizationRoleFilter = elements.organizationRoleFilter.value;
    renderOrganization();
    syncHashQueryState();
  });
  elements.organizationStatusFilter.addEventListener("change", () => {
    state.organizationStatusFilter = elements.organizationStatusFilter.value as "active" | "inactive" | "all";
    renderOrganization();
    syncHashQueryState();
  });
  elements.organizationGroupFilter.addEventListener("change", () => {
    state.organizationGroupFilter = elements.organizationGroupFilter.value;
    renderOrganization();
    syncHashQueryState();
  });
  elements.organizationGroupTypeFilter.addEventListener("change", () => {
    state.organizationGroupTypeFilter = elements.organizationGroupTypeFilter.value;
    renderOrganization();
    syncHashQueryState();
  });
  for (const button of [elements.previousTop, elements.previousBottom]) button.addEventListener("click", () => { state.currentPage -= 1; renderDocuments(); });
  for (const button of [elements.nextTop, elements.nextBottom]) button.addEventListener("click", () => { state.currentPage += 1; renderDocuments(); });
  for (const button of [elements.previousMeetingTop, elements.previousMeetingBottom]) button.addEventListener("click", () => { state.meetingCurrentPage -= 1; renderMeetings(); });
  for (const button of [elements.nextMeetingTop, elements.nextMeetingBottom]) button.addEventListener("click", () => { state.meetingCurrentPage += 1; renderMeetings(); });
}

function hydrateViewerFromDataset(dataset: PublicDataSet, isInitialPaint: boolean): void {
  state.data = dataset;
  state.indexes = buildRelationIndexes(
    dataset.documents,
    dataset.meetings,
    dataset.agendaItems,
    dataset.meetingDocumentRelations,
    dataset.meetingItemDocumentRelations,
  );
  state.subjectIndex = buildSubjectIndex(
    dataset.agendaItems,
    [pick(dataset.latest?.municipality_name), pick(dataset.latest?.municipality)].filter(Boolean).join(" ") || "huizen",
  );
  state.attributionIndex = buildAttributionIndex(
    dataset.documents,
    dataset.organizationGroups,
    dataset.organizationPersons,
    dataset.organizationGroupMemberships,
    dataset.meetings,
    dataset.politicalAttribution,
    pick(dataset.latest?.municipality) || "huizen",
    state.indexes,
  );
  clearDerivedCaches();
  populateTypeFilter();
  populateFilterDropdowns();
  renderSummary();
  renderOverview();
  renderDashboard();
  applyFilters();
  renderMeetings();
  renderOrganization();

  if (!isInitialPaint) {
    if (state.selectedDocumentId) {
      const selectedDoc = findDocumentById(state.selectedDocumentId);
      if (selectedDoc) renderDocumentDetail(selectedDoc);
    }
    if (state.selectedMeetingId) {
      const selectedMeeting = findMeetingById(state.selectedMeetingId);
      if (selectedMeeting) renderMeetingDetail(selectedMeeting);
    }
  }
  applyHashState(false);

  window.OpenRISMonitor = {
    indexes: state.indexes,
    focusDocumentById(documentId: string) {
      const documentRecord = findDocumentById(documentId);
      if (documentRecord) {
        setActiveView("documents", false, false);
        updateHash(documentHashFor(documentRecord));
        ensureDocumentVisible(documentRecord);
        selectDocument(documentRecord, true);
      }
    },
    focusMeetingById(meetingId: string) {
      const meeting = findMeetingById(meetingId);
      if (meeting) {
        setActiveView("meetings", true, false);
        selectMeeting(meeting, true);
      }
    },
  };
}

async function init(): Promise<void> {
  attachEvents();
  const fullData = await loadPublicDataProgressively((initialData) => {
    hydrateViewerFromDataset(initialData, true);
  });
  if (fullData !== state.data) {
    hydrateViewerFromDataset(fullData, false);
  }
}

declare global {
  interface Window {
    OpenRISMonitor?: {
      indexes: RelationIndexes;
      focusDocumentById: (documentId: string) => void;
      focusMeetingById: (meetingId: string) => void;
    };
  }
}

init().catch((error: unknown) => {
  console.error(error);
  elements.statusMessage.textContent = "De viewer kon de publieke exports niet laden. Controleer data/public en de browserconsole.";
});
