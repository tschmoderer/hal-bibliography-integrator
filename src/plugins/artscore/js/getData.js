import { fetchJournalData } from "./scopus";
import { fetchArticleData } from "./semantic";
import { fetchJournalQuartile } from "./scimago";
import { fetchOpenAlexSource, fetchOpenAlexWork } from "../../../js/hbi_openalex";
import artscore_data from '../data/scimagojr.json';

/* Citations of the article: { nb, url, source } */
async function get_citations(articleData, config, debug) {
    const doi = articleData["doiId_s"];

    try {
        const work = await fetchOpenAlexWork(doi);
        if (typeof work["cited_by_count"] !== "number") {
            throw new Error(`No citation count returned for DOI ${doi}`);
        }
        return { "nb": work["cited_by_count"], "url": work["id"], "source": "OpenAlex" };
    } catch (error) {
        // DOI unknown to OpenAlex, network error...: try Semantic Scholar
        if (debug) {
            console.warn("HBI ARTSCORE PLUGIN: OpenAlex citations unavailable for", articleData["halId_s"], error);
        }
    }

    const article = await fetchArticleData(doi, config, debug);
    return { "nb": article["nb"], "url": article["src"], "source": "Semantic Scholar" };
}

/* Impact metric of the journal: { label, title, score, url } */
async function get_journal_metric(articleData, config, debug) {
    const issns = [articleData["journalIssn_s"], articleData["journalEissn_s"]];

    if (config["source"] === "scopus") {
        try {
            const journal = await fetchJournalData(issns[0] ?? issns[1], config, debug);
            return { "label": "CiteScore", "title": "CiteScore (Scopus)", "score": journal["score"], "url": journal["url"] };
        } catch (error) {
            // Key refused, quota exceeded, unknown journal...: the OpenAlex metric below has its own label
            console.warn("HBI ARTSCORE PLUGIN: Scopus unavailable for", articleData["halId_s"], "- using OpenAlex");
        }
    }

    const journal = await fetchOpenAlexSource(issns);
    const score = journal["summary_stats"]?.["2yr_mean_citedness"];
    if (typeof score !== "number") {
        throw new Error(`No 2-year mean citedness for ${journal["display_name"]}`);
    }
    return { "label": "Cites/doc", "title": "2-year mean citedness: average citations per article (OpenAlex)", "score": score.toFixed(1), "url": journal["id"] };
}

/*
Gather the data displayed next to an article:
    - Citations: OpenAlex, then Semantic Scholar if OpenAlex does not know the DOI
    - Journal impact: OpenAlex 2-year mean citedness, or Scopus CiteScore if config["source"] is "scopus"
    - Quartile, SJR and h-index of the journal: Scimago
*/
export async function get_artdata(articleData, config, debug = false) {
    // The sources are independent: query them in parallel and keep whatever succeeds
    const [journal, scimago, citations] = await Promise.allSettled([
        get_journal_metric(articleData, config, debug),
        fetchJournalQuartile(articleData["journalTitle_s"], [articleData["journalIssn_s"], articleData["journalEissn_s"]], config, debug),
        get_citations(articleData, config, debug),
    ]);

    const res = {
        "journal": { "success": journal.status === "fulfilled", ...journal.value },
        "citations": { "success": citations.status === "fulfilled", ...citations.value },
        "scimago": { "success": scimago.status === "fulfilled" },
    };

    if (scimago.status === "fulfilled") {
        res["scimago"]["categories"] = scimago.value["Categories"];
        res["scimago"]["sjr"] = scimago.value["SJR"];
        res["scimago"]["year"] = artscore_data["0"];
        res["scimago"]["hindex"] = scimago.value["H index"];
        res["scimago"]["url"] = scimago.value["Sourceid"];
    } else if (debug) {
        console.warn("HBI ARTSCORE PLUGIN: Scimago data unavailable for", articleData["halId_s"], scimago.reason);
    }
    if (journal.status === "rejected") {
        console.warn("HBI ARTSCORE PLUGIN: Journal metric unavailable for", articleData["halId_s"], journal.reason);
    }
    if (citations.status === "rejected") {
        console.warn("HBI ARTSCORE PLUGIN: Citations unavailable for", articleData["halId_s"], citations.reason);
    }

    return res;
}
