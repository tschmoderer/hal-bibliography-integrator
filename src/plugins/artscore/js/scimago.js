import artscore_data from '../data/scimagojr.json' assert { type: 'json' };

/* "0007-9235" -> "00079235"; anything that is not an ISSN -> "" */
export function normalizeIssn(issn) {
  const s = String(issn ?? "").toUpperCase().replace(/[^0-9X]/g, "");
  return /^\d{7}[\dX]$/.test(s) ? s : "";
}

/* Ignore case, accents, punctuation, "&" vs "and" and a leading "The" */
export function normalizeTitle(title) {
  return String(title ?? "")
    .replace(/&amp;/gi, "&")
    .normalize("NFKD").replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^the /, "");
}

let index = null;

function push(map, key, journal) {
  if (!key) return;
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(journal);
}

function getIndex() {
  if (index === null) {
    index = { issn: new Map(), title: new Map() };
    for (const k in artscore_data) {
      if (k === "0") continue; // "0" holds the scimago year
      const journal = artscore_data[k];
      for (const issn of (journal["Issn"] ?? "").split(",")) {
        push(index.issn, normalizeIssn(issn), journal);
      }
      push(index.title, normalizeTitle(journal["Title"]), journal);
    }
  }
  return index;
}

/*
Find a journal in the scimago database, in this order:
  1. ISSN / eISSN
  2. title given by the user in config["scimago"]
  3. normalized title, only if a single journal has it (homonyms are rejected)
Returns { journal, method } or null.
*/
export function matchJournal(journalTitle, issns = [], overrides = {}) {
  const { issn: byIssn, title: byTitle } = getIndex();

  const title = normalizeTitle(journalTitle);
  for (const issn of issns.flat().map(normalizeIssn)) {
    const found = byIssn.get(issn) ?? [];
    // a few ISSNs are shared by two scimago entries: the title decides
    const journal = found.length === 1 ? found[0] : found.find(j => normalizeTitle(j["Title"]) === title);
    if (journal) return { journal, method: "issn" };
  }

  if (journalTitle && Object.hasOwn(overrides, journalTitle)) {
    const target = overrides[journalTitle];
    const found = byTitle.get(normalizeTitle(target)) ?? [];
    const journal = found.find(j => j["Title"] === target) ?? found[0];
    return journal ? { journal, method: "config" } : null;
  }

  const found = byTitle.get(title) ?? [];
  return found.length === 1 ? { journal: found[0], method: "title" } : null;
}

/*
Lookup data in the scimago database for a scientific journal 
*/
export async function fetchJournalQuartile(journalTitle, issns, config, debug) {
  const match = matchJournal(journalTitle, issns, config["scimago"]);

  if (match === null) {
    throw new Error(`Journal: ${journalTitle} (ISSN: ${issns.filter(Boolean).join(", ") || "none"}) not found in scimago`);
  }

  if (debug) {
    console.log(`HBI ARTSCORE PLUGIN: scimago match (${match.method}):`, match.journal);
  }
  return match.journal;
}
