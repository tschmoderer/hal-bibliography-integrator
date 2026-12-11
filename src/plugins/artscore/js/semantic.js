const apiUrl = 'https://api.semanticscholar.org/graph/v1/paper/';

export async function fetchArticleData(artDOI, config, debug) {
    if (!artDOI) {
        throw new Error("No DOI for this article");
    }

    try {
        var url = new URL(apiUrl + "DOI:" + artDOI);
        const param = new URLSearchParams({
            fields: [
                "citationCount",
                "isOpenAccess",
                "url",
            ]
        });
        url.search = param.toString();

        const response = await fetch(url, {
            headers: {
                'Content-Type': 'application/json',
            }
        });
        if (!response.ok) {
            throw new Error(`Semantic Scholar API error: ${response.status} ${response.statusText}`);
        }
        const data = await response.json();
        if (typeof data["citationCount"] !== "number") {
            throw new Error(`No citation count returned for DOI ${artDOI}`);
        }

        if (debug) {
            console.log(data);
            console.log(`Number of citations for the article "${artDOI}": ${data["citationCount"]}`);
        }


        return {
            "nb": data["citationCount"], 
            "src": data["url"],
        };
    } catch (error) {
        if (debug) {
            console.error('Error fetching article citations:', error);
        }
        throw error;
    }
};