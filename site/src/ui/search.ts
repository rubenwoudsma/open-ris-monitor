export type ActiveViewName = "documents" | "overview" | "meetings" | "organization" | "dashboard";

export interface ParsedHashState {
  view: ActiveViewName;
  legacyDocumentId: string;
  params: Record<string, string>;
}

export function foldDiacritics(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeQuery(query: string): string[] {
  const folded = foldDiacritics(query);
  if (!folded) return [];
  return folded.split(" ").filter(Boolean);
}

export function matchesSearchTokens(foldedBlob: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  for (const token of tokens) {
    if (!foldedBlob.includes(token)) return false;
  }
  return true;
}

export interface CouncilTermDefinition {
  value: string;
  label: string;
  startDate: string;
  endDate: string;
}

// Default Dutch 4-year municipal council terms (Gemeentewet / Kieswet late-March cycle).
// Forks for merged municipalities (herindeling) can override via `council_terms` in municipality YAML / latest.json.
export const DEFAULT_COUNCIL_TERMS: readonly CouncilTermDefinition[] = [
  {
    value: "term:2026-2030",
    label: "Raadsperiode 2026–2030",
    startDate: "2026-04-01",
    endDate: "2030-03-31",
  },
  {
    value: "term:2022-2026",
    label: "Raadsperiode 2022–2026",
    startDate: "2022-03-30",
    endDate: "2026-03-31",
  },
  {
    value: "term:2018-2022",
    label: "Raadsperiode 2018–2022",
    startDate: "2018-03-29",
    endDate: "2022-03-29",
  },
];

export const COUNCIL_TERMS: readonly CouncilTermDefinition[] = DEFAULT_COUNCIL_TERMS;

export function resolveCouncilTerms(rawTerms?: unknown): readonly CouncilTermDefinition[] {
  if (!Array.isArray(rawTerms) || rawTerms.length === 0) return DEFAULT_COUNCIL_TERMS;
  const parsed: CouncilTermDefinition[] = [];
  for (const entry of rawTerms) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const value = typeof rec.value === "string" ? rec.value.trim() : "";
    const label = typeof rec.label === "string" ? rec.label.trim() : "";
    const startDate =
      typeof rec.startDate === "string"
        ? rec.startDate.trim()
        : typeof rec.start_date === "string"
          ? rec.start_date.trim()
          : "";
    const endDate =
      typeof rec.endDate === "string"
        ? rec.endDate.trim()
        : typeof rec.end_date === "string"
          ? rec.end_date.trim()
          : "";
    if (value && label && /^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      parsed.push({ value: value.startsWith("term:") ? value : `term:${value}`, label, startDate, endDate });
    }
  }
  return parsed.length > 0 ? parsed : DEFAULT_COUNCIL_TERMS;
}

export function extractIsoDate(dateLike: string): string {
  const trimmed = dateLike.trim();
  if (trimmed.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  return "";
}

export function extractIsoYear(dateLike: string): string {
  const trimmed = dateLike.trim();
  if (trimmed.length >= 4 && /^\d{4}/.test(trimmed)) {
    return trimmed.slice(0, 4);
  }
  return "";
}

export function matchesPeriodOrYear(
  dateLike: string,
  filterValue: string,
  terms: readonly CouncilTermDefinition[] = DEFAULT_COUNCIL_TERMS,
): boolean {
  if (!filterValue) return true;
  if (filterValue.startsWith("term:")) {
    const term = terms.find((item) => item.value === filterValue);
    if (!term) return true;
    const isoDate = extractIsoDate(dateLike);
    if (!isoDate) return false;
    return isoDate >= term.startDate && isoDate <= term.endDate;
  }
  return extractIsoYear(dateLike) === filterValue;
}

export function periodOrYearLabel(
  filterValue: string,
  terms: readonly CouncilTermDefinition[] = DEFAULT_COUNCIL_TERMS,
): string {
  if (!filterValue) return "";
  const term = terms.find((item) => item.value === filterValue);
  return term ? term.label : `Jaar: ${filterValue}`;
}

export function formatOverviewTitle(rawTitle: string): string {
  let cleaned = rawTitle.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return "Geen titel";

  // Strip repetitive Besluitblad prefix and trailing uppercase outcome stamp (already shown as badge)
  cleaned = cleaned.replace(/^besluitblad\s*(?:\+|en)\s*/i, "");
  cleaned = cleaned.replace(/^(?:aangenomen|verworpen|ingetrokken|aangehouden)\s*[-:]?\s*/i, "");
  cleaned = cleaned.replace(/\s+(?:AANGENOMEN|VERWORPEN|INGETROKKEN|AANGEHOUDEN)\s*$/, "");

  // Strip inline numeric date stamps inside motion/amendment headers (e.g. "Motie M2 28102026 " or "Motie M 6 2026-11-5 ")
  cleaned = cleaned.replace(
    /^((?:motie|amendement)\s+[a-z]?\s*\d+[a-z]?)\s+(?:\d{8}|\d{1,2}-\d{1,2}-\d{4}|\d{4}-\d{1,2}-\d{1,2})\s+/i,
    "$1 · ",
  );

  // Condense verbose B&W question/answer boilerplate while keeping the subject and type clear
  const answerTopic = cleaned.match(
    /^(?:brief\s+)?(?:beantwoording|antwoord(?:en|brief)?)\b.*?\b(?:over|inzake)\s+(.{12,})$/i,
  );
  if (answerTopic?.[1]) {
    return `Beantwoording: ${answerTopic[1].trim()}`;
  }
  const questionTopic = cleaned.match(
    /^(?:aanvullende\s+)?(?:schriftelijke\s+)?(?:raads|commissie)vragen\b.*?\b(?:over|inzake)\s+(.{12,})$/i,
  );
  if (questionTopic?.[1]) {
    return `Vragen: ${questionTopic[1].trim()}`;
  }

  return cleaned.length >= 12 ? cleaned : rawTitle.trim();
}

function parseQueryPairs(rawQuery: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!rawQuery) return result;
  for (const part of rawQuery.split("&")) {
    if (!part) continue;
    const eqIndex = part.indexOf("=");
    if (eqIndex < 0) {
      result[decodeURIComponent(part)] = "";
    } else {
      const key = decodeURIComponent(part.slice(0, eqIndex));
      const val = decodeURIComponent(part.slice(eqIndex + 1));
      if (key) result[key] = val;
    }
  }
  return result;
}

export function serializeQueryPairs(params: Record<string, string>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (!value) continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }
  return parts.join("&");
}

export function parseHashRoute(rawHash: string): ParsedHashState {
  const trimmed = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
  if (!trimmed) {
    return { view: "documents", legacyDocumentId: "", params: {} };
  }

  const qIndex = trimmed.indexOf("?");
  const pathPart = qIndex >= 0 ? trimmed.slice(0, qIndex) : trimmed;
  const queryPart = qIndex >= 0 ? trimmed.slice(qIndex + 1) : "";
  const params = parseQueryPairs(queryPart);

  if (pathPart.startsWith("documents/")) {
    const legacyDocumentId = decodeURIComponent(pathPart.slice("documents/".length));
    return { view: "documents", legacyDocumentId, params };
  }
  if (pathPart === "overzicht" || pathPart === "overview") {
    return { view: "overview", legacyDocumentId: "", params };
  }
  if (pathPart === "meetings" || pathPart === "vergaderingen") {
    return { view: "meetings", legacyDocumentId: "", params };
  }
  if (pathPart === "organization" || pathPart === "organisatie") {
    return { view: "organization", legacyDocumentId: "", params };
  }
  if (pathPart === "dashboard" || pathPart === "datakwaliteit") {
    return { view: "dashboard", legacyDocumentId: "", params };
  }
  return { view: "documents", legacyDocumentId: "", params };
}

export function buildHashRoute(
  view: ActiveViewName,
  params: Record<string, string> = {},
  legacyDocumentId = "",
): string {
  if (view === "documents" && legacyDocumentId && Object.values(params).every((v) => !v)) {
    return `#documents/${encodeURIComponent(legacyDocumentId)}`;
  }
  const base =
    view === "overview"
      ? "#overzicht"
      : view === "meetings"
        ? "#meetings"
        : view === "organization"
          ? "#organization"
          : view === "dashboard"
            ? "#datakwaliteit"
            : "#documents";
  const mergedParams = legacyDocumentId ? { doc: legacyDocumentId, ...params } : params;
  const serialized = serializeQueryPairs(mergedParams);
  return serialized ? `${base}?${serialized}` : base;
}
