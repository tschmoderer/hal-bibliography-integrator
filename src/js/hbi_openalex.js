/*
OpenAlex client shared by the plugins.
Requests for a single work (DOI) or source (ISSN) are free and need no API key,
but they are limited per second: they go through a queue, and each one is sent
only once per page. An API key is optional: hbi_config["openalex"]["apiKey"].
*/
const API_URL = "https://api.openalex.org";
const DELAY = 150;          // ms between two requests: under 7/s, the limit without a key is 10/s
const TIMEOUT = 15000;      // ms
const MAX_ATTEMPTS = 3;

let apiKey = "";
let nextStart = 0;
const cache = new Map();

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

export function set_openalex_config(hbi_config) {
    apiKey = hbi_config?.["openalex"]?.["apiKey"] || apiKey;
}

async function request(url) {
    for (let attempt = 1; ; attempt++) {
        const start = Math.max(Date.now(), nextStart);
        nextStart = start + DELAY;
        await sleep(start - Date.now());

        const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
        if (response.ok) {
            return response.json();
        }
        if (response.status !== 429 || attempt === MAX_ATTEMPTS) {
            throw new Error(`OpenAlex error: ${response.status}`);
        }
        await sleep(1000 * attempt);
    }
}

function get(path, select) {
    const params = new URLSearchParams({ select });
    if (apiKey) {
        params.set("api_key", apiKey);
    }
    const url = `${API_URL}/${path}?${params}`;
    if (!cache.has(url)) {
        cache.set(url, request(url));
    }
    return cache.get(url);
}

/* Citations of a publication: { id, cited_by_count, counts_by_year } */
export async function fetchOpenAlexWork(doi) {
    if (!doi) {
        throw new Error("No DOI for this publication");
    }
    const id = encodeURIComponent(String(doi).trim().toLowerCase()).replace(/%2F/g, "/");
    return get(`works/doi:${id}`, "id,cited_by_count,counts_by_year");
}

/* Metrics of a journal: { id, display_name, summary_stats } */
export async function fetchOpenAlexSource(issns) {
    const list = issns.flat().filter(Boolean);
    let error = new Error("No ISSN for this journal");
    for (const issn of list) {
        try {
            return await get(`sources/issn:${encodeURIComponent(issn)}`, "id,display_name,summary_stats");
        } catch (e) {
            error = e;
        }
    }
    throw error;
}
