import { getDocumentIdentifiers } from "./relations.js";
import { pick } from "../ui/format.js";
import { foldDiacritics } from "../ui/search.js";
const OUTCOME_RULES = [
    ["aangenomen", /\baangenomen\b/i],
    ["verworpen", /\bverworpen\b/i],
    ["ingetrokken", /\bingetrokken\b/i],
    ["aangehouden", /\baangehouden\b/i],
];
export function outcomeLabel(outcome) {
    switch (outcome) {
        case "aangenomen":
            return "Aangenomen";
        case "verworpen":
            return "Verworpen";
        case "ingetrokken":
            return "Ingetrokken";
        case "aangehouden":
            return "Aangehouden";
        default:
            return "";
    }
}
export function provenanceBadgeText(kind, provenance) {
    if (kind === "outcome") {
        return provenance === "api_relation" ? "Status uit RIS API" : "Status uit titel";
    }
    if (kind === "party") {
        return provenance === "api_relation" ? "Partij uit RIS API" : "Partij vermeld in titel";
    }
    return provenance === "api_relation" ? "Indiener uit RIS API" : "Indiener vermeld in titel";
}
function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function normalizeHyphensAndFold(value) {
    return foldDiacritics(value).replace(/\s*-\s*/g, "-");
}
export function classifyInstrumentKind(documentRecord) {
    const normType = pick(documentRecord.normalized_document_type, documentRecord.type).toLowerCase();
    const sourceType = pick(documentRecord.document_type).toLowerCase();
    if (normType === "motion" || sourceType.includes("motie"))
        return "motion";
    if (normType === "amendment" || sourceType.includes("amendement"))
        return "amendment";
    if (normType === "answer" || sourceType.includes("beantwoording"))
        return "answer";
    if (normType === "question" || sourceType.includes("vragen"))
        return "question";
    return null;
}
export function buildFractieRegexes(group, municipalitySlug = "huizen") {
    const name = pick(group.name);
    if (!name)
        return [];
    const muni = municipalitySlug.toLowerCase();
    const phrasesCi = new Set([name]);
    const acronymsCs = new Set();
    const acronymsCi = new Set();
    if (name.toLowerCase().includes("gemeente belangen")) {
        phrasesCi.add(name.replace(/gemeente\s+belangen/i, "Gemeentebelangen"));
        acronymsCi.add("GBH");
    }
    if (name.toLowerCase().includes("dorpsbelangen")) {
        phrasesCi.add("Dorpsbelangen");
        acronymsCi.add("DBH");
    }
    if (name.length >= 8 && !name.includes(" ") && name.toUpperCase() !== name) {
        const splitCamel = name.replace(/([a-z])([A-Z])/g, "$1 $2");
        if (splitCamel !== name)
            phrasesCi.add(splitCamel);
        const caps = name.replace(/[^A-Z]/g, "");
        if (caps.length >= 2 && caps.length <= 5)
            acronymsCs.add(caps);
    }
    if (name.length <= 4 && /[A-Z]/.test(name) && name.toUpperCase() === name) {
        if (muni)
            phrasesCi.add(`${name} ${muni.charAt(0).toUpperCase()}${muni.slice(1)}`);
        phrasesCi.delete(name);
        if (name === "PRO" || name.length <= 2)
            acronymsCs.add(name);
        else
            acronymsCi.add(name);
    }
    const words = name.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
        const firstWord = words[0] ?? "";
        const lastWord = words[words.length - 1] ?? "";
        if (muni && lastWord.toLowerCase() === muni && words.length === 2 && firstWord.toUpperCase() === firstWord && firstWord.length >= 2) {
            if (firstWord === "PRO" || firstWord.length <= 2)
                acronymsCs.add(firstWord);
            else
                acronymsCi.add(firstWord);
        }
        else {
            const acroMixed = words
                .map((w) => (w.toLowerCase() === "voor" || w.toLowerCase() === "van" ? w.charAt(0).toLowerCase() : w.charAt(0).toUpperCase()))
                .join("");
            const acroUpper = acroMixed.toUpperCase();
            if (acroUpper.length === 2 && !["TH", "DH", "PH"].includes(acroUpper)) {
                acronymsCs.add(acroUpper);
            }
            else if (acroUpper.length >= 3) {
                acronymsCi.add(acroMixed);
                acronymsCi.add(acroUpper);
            }
        }
    }
    const regexes = [];
    for (const phrase of [...phrasesCi].sort((a, b) => b.length - a.length)) {
        regexes.push(new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(phrase)}(?![A-Za-z0-9])`, "i"));
    }
    for (const acro of [...acronymsCi].sort((a, b) => b.length - a.length)) {
        regexes.push(new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(acro)}(?![A-Za-z0-9])`, "i"));
    }
    for (const acro of [...acronymsCs].sort((a, b) => b.length - a.length)) {
        regexes.push(new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(acro)}(?![A-Za-z0-9])`));
    }
    return regexes;
}
function personDisplayName(person) {
    const explicit = pick(person.display_name).replace(/\.$/, "").trim();
    if (explicit && explicit !== ". .")
        return explicit;
    return [pick(person.first_name), pick(person.preposition), pick(person.last_name).replace(/\.$/, "")]
        .filter((p) => p && p !== ".")
        .join(" ");
}
function personSurnameFolded(person) {
    const last = pick(person.last_name).replace(/\.$/, "").trim();
    const prep = pick(person.preposition).trim();
    return normalizeHyphensAndFold(prep ? `${prep} ${last}` : last);
}
function personFirstInitial(person) {
    const first = normalizeHyphensAndFold(pick(person.first_name).replace(/\./g, ""));
    return first ? first.charAt(0) : "";
}
export function personLookupKeys(personId, displayName) {
    const keys = [];
    if (personId)
        keys.push(personId);
    const foldedName = normalizeHyphensAndFold(displayName.replace(/\.$/, ""));
    if (foldedName)
        keys.push(`name:${foldedName}`);
    return keys;
}
function pushUnique(map, key, value) {
    if (!key || !value)
        return;
    const list = map.get(key) ?? [];
    if (!list.includes(value)) {
        list.push(value);
        map.set(key, list);
    }
}
export function buildAttributionIndex(documents, groups, persons, memberships, meetings, precomputedReport, municipalitySlug = "huizen") {
    const byDocumentId = new Map();
    const documentIdsByGroupId = new Map();
    const documentIdsByPersonKey = new Map();
    const dmuNameByGroupId = new Map();
    const meetingCountByGroupId = new Map();
    // Map Organisatie groups (Commissie / Gemeenteraad) to meeting dmu_name safely by name
    const dmuCounts = new Map();
    for (const meeting of meetings) {
        const dmu = pick(meeting.dmu_name);
        if (dmu)
            dmuCounts.set(dmu, (dmuCounts.get(dmu) ?? 0) + 1);
    }
    const dmuEntries = [...dmuCounts.entries()];
    for (const group of groups) {
        const gId = pick(group.id, group.source_id);
        const gName = pick(group.name);
        if (!gId || !gName)
            continue;
        const gFolded = foldDiacritics(gName);
        let matchedDmu = "";
        if (dmuCounts.has(gName)) {
            matchedDmu = gName;
        }
        else if (gFolded === "gemeenteraad" && dmuCounts.has("Raadsvergadering")) {
            matchedDmu = "Raadsvergadering";
        }
        else {
            const partial = dmuEntries.find(([dmu]) => {
                const dFolded = foldDiacritics(dmu);
                return dFolded === gFolded || (gFolded.length >= 12 && (dFolded.includes(gFolded) || gFolded.includes(dFolded)));
            });
            if (partial)
                matchedDmu = partial[0];
        }
        if (matchedDmu) {
            dmuNameByGroupId.set(gId, matchedDmu);
            meetingCountByGroupId.set(gId, dmuCounts.get(matchedDmu) ?? 0);
        }
    }
    const registerItem = (item) => {
        byDocumentId.set(item.document_id, item);
        for (const gId of item.group_ids) {
            pushUnique(documentIdsByGroupId, gId, item.document_id);
        }
        for (let i = 0; i < item.person_ids.length; i += 1) {
            const pId = item.person_ids[i] ?? "";
            const pName = item.person_names[i] ?? "";
            for (const pKey of personLookupKeys(pId, pName)) {
                pushUnique(documentIdsByPersonKey, pKey, item.document_id);
            }
        }
    };
    for (const pre of precomputedReport?.attributions ?? []) {
        if (pre && pre.document_id) {
            registerItem(pre);
        }
    }
    // Client-side fallback attribution for any political documents not yet in precomputedReport
    const fracties = groups.filter((g) => pick(g.type).toLowerCase() === "fractie");
    const fractieIds = new Set(fracties.map((g) => pick(g.id)).filter(Boolean));
    const compiledFracties = fracties.map((g) => ({
        group: g,
        id: pick(g.id, g.source_id),
        name: pick(g.name, g.id),
        regexes: buildFractieRegexes(g, municipalitySlug),
    }));
    const personFractieIds = new Map();
    for (const mem of memberships) {
        const gId = pick(mem.group_id);
        const pId = pick(mem.person_id);
        if (fractieIds.has(gId) && pId) {
            const set = personFractieIds.get(pId) ?? new Set();
            set.add(gId);
            personFractieIds.set(pId, set);
        }
    }
    const uniquePersons = new Map();
    for (const person of persons) {
        const disp = personDisplayName(person);
        const sur = personSurnameFolded(person);
        if (sur.length < 3 || disp.toLowerCase().includes("(go)") || !disp)
            continue;
        const key = `${normalizeHyphensAndFold(disp)}|${sur}`;
        const existing = uniquePersons.get(key);
        if (!existing) {
            uniquePersons.set(key, person);
        }
        else {
            const prevId = pick(existing.id);
            const curId = pick(person.id);
            const merged = new Set([...(personFractieIds.get(prevId) ?? []), ...(personFractieIds.get(curId) ?? [])]);
            if (prevId)
                personFractieIds.set(prevId, merged);
        }
    }
    const personsBySurname = new Map();
    for (const person of uniquePersons.values()) {
        const sur = personSurnameFolded(person);
        const list = personsBySurname.get(sur) ?? [];
        list.push(person);
        personsBySurname.set(sur, list);
    }
    for (const doc of documents) {
        const docId = getDocumentIdentifiers(doc)[0] ?? "";
        if (!docId || byDocumentId.has(docId))
            continue;
        const kind = classifyInstrumentKind(doc);
        if (!kind)
            continue;
        const combined = `${pick(doc.title, doc.description)} ${pick(doc.filename)}`.trim();
        const folded = normalizeHyphensAndFold(combined);
        let outcome = null;
        if (kind === "motion" || kind === "amendment") {
            for (const [code, re] of OUTCOME_RULES) {
                if (re.test(combined)) {
                    outcome = code;
                    break;
                }
            }
        }
        const matchedGroupIds = [];
        const matchedGroupNames = [];
        const matchedGroupIdSet = new Set();
        for (const entry of compiledFracties) {
            if (entry.id && entry.regexes.some((re) => re.test(combined))) {
                matchedGroupIds.push(entry.id);
                matchedGroupNames.push(entry.name);
                matchedGroupIdSet.add(entry.id);
            }
        }
        const matchedPersonIds = [];
        const matchedPersonNames = [];
        const matchedPersonIdSet = new Set();
        for (const person of uniquePersons.values()) {
            const pId = pick(person.id);
            const disp = personDisplayName(person);
            const dispFolded = normalizeHyphensAndFold(disp);
            if (pId &&
                dispFolded.length >= 6 &&
                new RegExp(`(?<![a-z0-9\\-])${escapeRegExp(dispFolded)}(?![a-z0-9\\-])`).test(folded)) {
                matchedPersonIdSet.add(pId);
                matchedPersonIds.push(pId);
                matchedPersonNames.push(disp);
            }
        }
        for (const [surname, candidates] of personsBySurname.entries()) {
            const escSur = escapeRegExp(surname);
            if (new RegExp(`\\bwethouders?\\s+[^,;()]*?(?<![a-z0-9\\-])${escSur}(?![a-z0-9\\-])`).test(folded)) {
                if (!new RegExp(`\\b(?:vragen|motie|amendement)\\s+(?:van\\s+)?(?:de\\s+heer|mevrouw|raadslid)\\s+(?:[a-z]\\.\\s*)*${escSur}(?![a-z0-9\\-])`).test(folded)) {
                    continue;
                }
            }
            const initRe = new RegExp(`(?<![a-z0-9])([a-z])\\.(?:[a-z]\\.)*\\s*${escSur}(?![a-z0-9\\-])`);
            const initMatch = folded.match(initRe);
            if (initMatch) {
                const initial = initMatch[1] ?? "";
                let narrowed = candidates.filter((p) => personFirstInitial(p) === initial);
                if (narrowed.length > 1 && matchedGroupIdSet.size > 0) {
                    narrowed = narrowed.filter((p) => [...(personFractieIds.get(pick(p.id)) ?? [])].some((gId) => matchedGroupIdSet.has(gId)));
                }
                if (narrowed.length === 1) {
                    const chosen = narrowed[0];
                    const pId = pick(chosen.id);
                    if (pId && !matchedPersonIdSet.has(pId)) {
                        matchedPersonIdSet.add(pId);
                        matchedPersonIds.push(pId);
                        matchedPersonNames.push(personDisplayName(chosen));
                    }
                }
                continue;
            }
            const bareRe = new RegExp(`\\b(?:heer|mevrouw|mw\\.?|dhr\\.?|raadslid|fractievoorzitter)\\s+${escSur}(?![a-z0-9\\-])`);
            if (bareRe.test(folded)) {
                let narrowed = candidates;
                if (narrowed.length > 1 && matchedGroupIdSet.size > 0) {
                    narrowed = narrowed.filter((p) => [...(personFractieIds.get(pick(p.id)) ?? [])].some((gId) => matchedGroupIdSet.has(gId)));
                }
                if (narrowed.length === 1) {
                    const chosen = narrowed[0];
                    const pId = pick(chosen.id);
                    if (pId && !matchedPersonIdSet.has(pId)) {
                        matchedPersonIdSet.add(pId);
                        matchedPersonIds.push(pId);
                        matchedPersonNames.push(personDisplayName(chosen));
                    }
                }
            }
        }
        if (outcome || matchedGroupIds.length > 0 || matchedPersonIds.length > 0) {
            registerItem({
                document_id: docId,
                instrument_kind: kind,
                outcome,
                outcome_provenance: outcome ? "title_match" : null,
                group_ids: matchedGroupIds,
                group_names: matchedGroupNames,
                person_ids: matchedPersonIds,
                person_names: matchedPersonNames,
                actor_provenance: matchedGroupIds.length > 0 || matchedPersonIds.length > 0 ? "title_match" : null,
            });
        }
    }
    return {
        byDocumentId,
        documentIdsByGroupId,
        documentIdsByPersonKey,
        dmuNameByGroupId,
        meetingCountByGroupId,
    };
}
//# sourceMappingURL=attribution.js.map