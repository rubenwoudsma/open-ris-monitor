import type {
  AgendaItemRecord,
  DocumentRecord,
  MeetingRecord,
  RelationIndexes,
} from "./types.js";
import { getDocumentIdentifiers, getRecordId } from "./relations.js";
import { pick, timestamp } from "../ui/format.js";
import { foldDiacritics } from "../ui/search.js";

export type BodyKind = "raad" | "commissie" | "college" | "overig";

export interface LineageStep {
  meetingId: string;
  meetingTitle: string;
  meetingDate: string;
  dmuName: string;
  bodyKind: BodyKind;
  agendaItemId: string;
  agendaItemTitle: string;
  matchKind: "direct" | "dossier" | "subject";
}

const PROCEDURAL_PREFIX_RE =
  /^(?:\d+(?:[.\-]\w+)*\.?\s*)*(?:raadsvoorstel|collegevoorstel|voorstel|bespreekpunt|hamerstuk|adviesstuk|besluitvorming|ter besluitvorming|ter advisering|ter bespreking|vaststellen|vaststelling|gewijzigd|inzake|betreffende|over|de|het|een)\b[\s:\-]*/i;

const SUBJECT_STOPWORDS = new Set([
  "de",
  "het",
  "een",
  "van",
  "voor",
  "door",
  "met",
  "aan",
  "bij",
  "tot",
  "over",
  "inzake",
  "en",
  "in",
  "op",
  "te",
  "gemeente",
  "huizen",
  "raadsvoorstel",
  "collegevoorstel",
  "raadsbesluit",
  "besluit",
  "voorstel",
  "vaststellen",
  "vaststelling",
]);

export function getMeetingBodyKind(meeting: MeetingRecord | undefined): BodyKind {
  const explicit = pick(meeting?.body_kind).toLowerCase();
  if (explicit === "raad" || explicit === "commissie" || explicit === "college" || explicit === "overig") {
    return explicit;
  }
  const label = foldDiacritics(pick(meeting?.dmu_name, meeting?.title, meeting?.description));
  if (!label) return "overig";
  if (label.includes("college") || label.includes("conformbesluit") || label.includes("b&w")) {
    return "college";
  }
  if (label.includes("commissie") || label.includes("rekenkamer") || label.includes("audit")) {
    return "commissie";
  }
  if (label.includes("raad")) {
    return "raad";
  }
  return "overig";
}

export function bodyKindLabel(kind: BodyKind): string {
  switch (kind) {
    case "raad":
      return "Gemeenteraad";
    case "commissie":
      return "Commissie";
    case "college":
      return "College B&W";
    default:
      return "Overig";
  }
}

export function isAgendaHeading(item: AgendaItemRecord | undefined): boolean {
  return item?.is_heading === true;
}

function parseNaturalNumberParts(raw: string): number[] {
  const matches = raw.match(/\d+/g);
  if (!matches) return [];
  return matches.map((part) => Number(part));
}

export function compareAgendaItems(
  a: AgendaItemRecord | undefined,
  b: AgendaItemRecord | undefined,
): number {
  const seqA = typeof a?.sequence === "number" ? a.sequence : typeof a?.sort_order === "number" ? a.sort_order : null;
  const seqB = typeof b?.sequence === "number" ? b.sequence : typeof b?.sort_order === "number" ? b.sort_order : null;
  if (seqA !== null && seqB !== null && seqA !== seqB) {
    return seqA - seqB;
  }
  if (seqA !== null && seqB === null) return -1;
  if (seqA === null && seqB !== null) return 1;

  const numA = parseNaturalNumberParts(pick(a?.number));
  const numB = parseNaturalNumberParts(pick(b?.number));
  const len = Math.max(numA.length, numB.length);
  for (let i = 0; i < len; i += 1) {
    const valA = numA[i];
    const valB = numB[i];
    if (valA === undefined) return -1;
    if (valB === undefined) return 1;
    if (valA !== valB) return valA - valB;
  }

  return pick(a?.title, a?.description).localeCompare(pick(b?.title, b?.description), "nl");
}

export function normalizeDossierSubject(rawTitle: string, extraStopwords?: Set<string>): string {
  let cleaned = foldDiacritics(rawTitle);
  for (let pass = 0; pass < 3; pass += 1) {
    const next = cleaned.replace(PROCEDURAL_PREFIX_RE, "").trim();
    if (next === cleaned) break;
    cleaned = next;
  }
  const tokens = cleaned
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(
      (token) =>
        token.length >= 3 && !SUBJECT_STOPWORDS.has(token) && !extraStopwords?.has(token),
    );
  if (tokens.length < 3) return "";
  const stem = tokens.join(" ");
  return stem.length >= 18 ? stem : "";
}

export interface SubjectIndex {
  agendaItemIdsBySubject: Map<string, string[]>;
  subjectByAgendaItemId: Map<string, string>;
}

export function buildSubjectIndex(
  agendaItems: AgendaItemRecord[],
  municipalityNameOrSlug = "",
): SubjectIndex {
  const extraStopwords = new Set(
    foldDiacritics(municipalityNameOrSlug.replace(/[-_]/g, " "))
      .split(/\s+/)
      .filter((w) => w.length >= 3),
  );
  const agendaItemIdsBySubject = new Map<string, string[]>();
  const subjectByAgendaItemId = new Map<string, string>();
  for (const item of agendaItems) {
    if (isAgendaHeading(item)) continue;
    const itemId = getRecordId(item);
    if (!itemId) continue;
    const stem = normalizeDossierSubject(pick(item.title, item.description), extraStopwords);
    if (!stem) continue;
    subjectByAgendaItemId.set(itemId, stem);
    const list = agendaItemIdsBySubject.get(stem) ?? [];
    if (!list.includes(itemId)) {
      list.push(itemId);
      agendaItemIdsBySubject.set(stem, list);
    }
  }
  return { agendaItemIdsBySubject, subjectByAgendaItemId };
}

function formatItemLabel(item: AgendaItemRecord | undefined): string {
  const num = pick(item?.number);
  const title = pick(item?.title, item?.description) || "Agendapunt";
  return num ? `${num}. ${title}` : title;
}

export function buildDocumentLineage(
  documentRecord: DocumentRecord,
  indexes: RelationIndexes,
  subjectIndex: SubjectIndex,
): LineageStep[] {
  const docKeys = getDocumentIdentifiers(documentRecord);
  const directMeetingIds = new Set<string>();
  const directItemIds = new Set<string>();
  for (const key of docKeys) {
    for (const mId of indexes.meetingIdsByDocumentId.get(key) ?? []) directMeetingIds.add(mId);
    for (const iId of indexes.agendaItemIdsByDocumentId.get(key) ?? []) directItemIds.add(iId);
  }

  const stepsByMeetingAndItem = new Map<string, LineageStep>();
  const anchorTimestamps: number[] = [];

  const registerStep = (
    meeting: MeetingRecord | undefined,
    item: AgendaItemRecord | undefined,
    matchKind: LineageStep["matchKind"],
  ): void => {
    if (!meeting) return;
    const meetingId = getRecordId(meeting);
    if (!meetingId) return;
    const itemId = item ? getRecordId(item) : "";
    const stepKey = `${meetingId}|${itemId}`;
    const existing = stepsByMeetingAndItem.get(stepKey);
    if (existing) {
      if (matchKind === "direct" || (matchKind === "dossier" && existing.matchKind === "subject")) {
        existing.matchKind = matchKind;
      }
      return;
    }
    const meetingDate = pick(meeting.date, meeting.start_date);
    stepsByMeetingAndItem.set(stepKey, {
      meetingId,
      meetingTitle: pick(meeting.title, meeting.description, meeting.dmu_name) || "Vergadering",
      meetingDate,
      dmuName: pick(meeting.dmu_name),
      bodyKind: getMeetingBodyKind(meeting),
      agendaItemId: itemId,
      agendaItemTitle: item ? formatItemLabel(item) : "",
      matchKind,
    });
  };

  for (const itemId of directItemIds) {
    const item = indexes.agendaItemsById.get(itemId);
    const meetingId = pick(item?.meeting_id, item?.meetingId);
    const meeting = meetingId ? indexes.meetingsById.get(meetingId) : undefined;
    if (meeting) {
      const ts = timestamp(pick(meeting.date));
      if (ts > 0) anchorTimestamps.push(ts);
      registerStep(meeting, item, "direct");
    }
  }

  for (const meetingId of directMeetingIds) {
    const hasItemInMeeting = [...stepsByMeetingAndItem.values()].some((s) => s.meetingId === meetingId);
    if (!hasItemInMeeting) {
      const meeting = indexes.meetingsById.get(meetingId);
      if (meeting) {
        const ts = timestamp(pick(meeting.date));
        if (ts > 0) anchorTimestamps.push(ts);
        registerStep(meeting, undefined, "direct");
      }
    }
  }

  // Traverse sibling documents in the same agenda items (shared dossier documents across Commissie -> Raad)
  const siblingDocIds = new Set<string>();
  for (const itemId of directItemIds) {
    for (const sibId of indexes.documentIdsByAgendaItemId.get(itemId) ?? []) {
      siblingDocIds.add(sibId);
    }
  }
  for (const sibId of siblingDocIds) {
    for (const sibItemId of indexes.agendaItemIdsByDocumentId.get(sibId) ?? []) {
      if (directItemIds.has(sibItemId)) continue;
      const item = indexes.agendaItemsById.get(sibItemId);
      const meetingId = pick(item?.meeting_id, item?.meetingId);
      const meeting = meetingId ? indexes.meetingsById.get(meetingId) : undefined;
      registerStep(meeting, item, "dossier");
    }
  }

  // Traverse normalized subject matches within +/- 150 days (e.g. Commissie -> Raadsvergadering)
  const candidateStems = new Set<string>();
  const docStem = normalizeDossierSubject(pick(documentRecord.title, documentRecord.description));
  if (docStem) candidateStems.add(docStem);
  for (const itemId of directItemIds) {
    const stem = subjectIndex.subjectByAgendaItemId.get(itemId);
    if (stem) candidateStems.add(stem);
  }

  const maxDeltaMs = 150 * 86_400_000;
  for (const stem of candidateStems) {
    for (const matchedItemId of subjectIndex.agendaItemIdsBySubject.get(stem) ?? []) {
      if (directItemIds.has(matchedItemId)) continue;
      const item = indexes.agendaItemsById.get(matchedItemId);
      const meetingId = pick(item?.meeting_id, item?.meetingId);
      const meeting = meetingId ? indexes.meetingsById.get(meetingId) : undefined;
      if (!meeting) continue;
      const ts = timestamp(pick(meeting.date));
      if (
        anchorTimestamps.length > 0 &&
        ts > 0 &&
        !anchorTimestamps.some((anchor) => Math.abs(ts - anchor) <= maxDeltaMs)
      ) {
        continue;
      }
      registerStep(meeting, item, "subject");
    }
  }

  const bodyOrder: Record<BodyKind, number> = { college: 0, commissie: 1, raad: 2, overig: 3 };
  return [...stepsByMeetingAndItem.values()].sort((a, b) => {
    const diff = timestamp(a.meetingDate) - timestamp(b.meetingDate);
    if (diff !== 0) return diff;
    return bodyOrder[a.bodyKind] - bodyOrder[b.bodyKind];
  });
}
