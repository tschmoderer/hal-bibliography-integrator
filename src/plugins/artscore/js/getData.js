import { fetchJournalData } from "./scopus";
import { fetchArticleData } from "./semantic";
import { fetchJournalQuartile } from "./scimago";
import artscore_data from '../data/scimagojr.json' assert { type: 'json' };

/*
- Call the different API to get data about article 
    - Call Elsevier scopus for CiteScore
    - Call SemanticScholar for Citations 
    - Fetch Scimago data for Impactfactor 
    - Call XX api for Impact Factor (or h-index?)
*/
export async function get_artdata(articleData, config, debug = false) {
    const scimago_year = artscore_data["0"];

    var res = {
        "scopus": {
            "success": false,
            "score": 0,
            "url": "",
        },

        "semantic": {
            "success": false,
            "citations": 0,
            "url": "",
        },

        "scimago": {
            "success": false,
            "categories": [],
            "sjr": 0,
            "year": scimago_year,
            "hindex": 0,
            "url": "",
        }
    };

    var journal_issn = articleData["journalIssn_s"];
    if (typeof journal_issn === 'undefined') {
        journal_issn = articleData["journalEissn_s"];
    }

    // The three sources are independent: query them in parallel and keep
    // whatever succeeds, so that a Scopus failure (missing ISSN, unknown
    // journal, quota...) no longer hides the Semantic Scholar citations.
    const [scopus, scimago, semantic] = await Promise.allSettled([
        fetchJournalData(journal_issn, config, debug),
        fetchJournalQuartile(articleData["journalTitle_s"], [articleData["journalIssn_s"], articleData["journalEissn_s"]], config, debug),
        fetchArticleData(articleData["doiId_s"], config, debug),
    ]);

    if (scopus.status === "fulfilled") {
        res["scopus"]["success"] = true;
        res["scopus"]["score"] = scopus.value["score"];
        res["scopus"]["url"] = scopus.value["url"];
    } else {
        console.warn("HBI ARTSCORE PLUGIN: Scopus data unavailable for", articleData["halId_s"], scopus.reason);
    }

    if (scimago.status === "fulfilled") {
        res["scimago"]["success"] = true;
        res["scimago"]["categories"] = scimago.value["Categories"];
        res["scimago"]["sjr"] = scimago.value["SJR"];
        res["scimago"]["hindex"] = scimago.value["H index"];
        res["scimago"]["url"] = scimago.value["Sourceid"];
    } else if (debug) {
        console.warn("HBI ARTSCORE PLUGIN: Scimago data unavailable for", articleData["halId_s"], scimago.reason);
    }

    if (semantic.status === "fulfilled") {
        res["semantic"]["success"] = true;
        res["semantic"]["citations"] = semantic.value["nb"];
        res["semantic"]["url"] = semantic.value["src"];
    } else {
        console.warn("HBI ARTSCORE PLUGIN: Semantic Scholar data unavailable for", articleData["halId_s"], semantic.reason);
    }

    return res;
}
