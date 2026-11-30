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

export function extractIsoYear(dateLike: string): string {
  const trimmed = dateLike.trim();
  if (trimmed.length >= 4 && /^\d{4}/.test(trimmed)) {
    return trimmed.slice(0, 4);
  }
  return "";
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
