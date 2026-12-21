#!/usr/bin/env python3
"""Croise le référentiel des revues de HAL (AuréHAL) avec scimagojr.json.

    python hal_scimago_match.py                 # toutes les revues HAL
    python hal_scimago_match.py --valid-only    # seulement les formes valides
    python hal_scimago_match.py --hal hal.json  # réutilise un téléchargement

Produit hal_journals.json (cache brut) et hal_scimago.csv, une ligne par revue
HAL. Les règles sont celles de js/scimago.js. Bibliothèque standard seulement.
"""
import argparse
import collections
import csv
import json
import re
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://api.archives-ouvertes.fr/ref/journal/"
FIELDS = "docid,title_s,issn_s,eissn_s,publisher_s,valid_s"
HERE = Path(__file__).resolve().parent


def first(value):
    if isinstance(value, list):
        value = value[0] if value else ""
    return "" if value is None else str(value)


def norm_issn(value):
    s = re.sub(r"[^0-9X]", "", first(value).upper())
    return s if re.fullmatch(r"[0-9]{7}[0-9X]", s) else ""


def norm_title(value):
    s = re.sub("&amp;", "&", first(value), flags=re.I)
    s = "".join(c for c in unicodedata.normalize("NFKD", s)
                if not unicodedata.category(c).startswith("M"))
    s = s.lower().replace("&", " and ")
    s = "".join(c if unicodedata.category(c)[0] in "LN" else " " for c in s)
    return re.sub(r"^the ", "", " ".join(s.split()))


def get(params):
    url = API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "hal-bibliography-integrator"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except OSError:
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)


def download(rows=5000):
    docs, cursor = [], "*"
    while True:
        data = get({"q": "*:*", "fl": FIELDS, "wt": "json", "rows": rows,
                    "sort": "docid asc", "cursorMark": cursor})
        if "response" not in data:
            raise SystemExit(f"Réponse inattendue de HAL : {str(data)[:500]}")
        total = data["response"]["numFound"]
        docs += data["response"]["docs"]
        print(f"HAL : {len(docs)}/{total}")
        following = data.get("nextCursorMark")
        if len(docs) >= total or not following or following == cursor:
            break
        cursor = following
        time.sleep(0.5)
    if len(docs) != total:
        raise SystemExit(f"Téléchargement incomplet : {len(docs)} revues sur {total}")
    return docs


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--hal", type=Path, help="référentiel HAL déjà téléchargé (JSON)")
    p.add_argument("--scimago", type=Path, default=HERE / "scimagojr.json")
    p.add_argument("--out", type=Path, default=Path("hal_scimago.csv"))
    p.add_argument("--valid-only", action="store_true")
    a = p.parse_args()

    if a.hal:
        hal = json.loads(a.hal.read_text(encoding="utf-8"))
    else:
        hal = download()
        Path("hal_journals.json").write_text(json.dumps(hal, ensure_ascii=False), encoding="utf-8")
    for field in ("title_s", "issn_s"):
        if not any(d.get(field) for d in hal):
            raise SystemExit(f"Champ {field} absent des données HAL ; champs reçus : {sorted(hal[0]) if hal else []}")
    if a.valid_only:
        hal = [d for d in hal if first(d.get("valid_s")) == "VALID"]

    data = json.loads(a.scimago.read_text(encoding="utf-8"))
    data.pop("0", None)
    by_issn, by_title = collections.defaultdict(list), collections.defaultdict(list)
    for j in data.values():
        for issn in filter(None, map(norm_issn, j["Issn"].split(","))):
            by_issn[issn].append(j)
        by_title[norm_title(j["Title"])].append(j)
    exact = {j["Title"] for j in data.values()}

    def match(doc):
        title = norm_title(doc.get("title_s"))
        for issn in filter(None, (norm_issn(doc.get("issn_s")), norm_issn(doc.get("eissn_s")))):
            found = by_issn.get(issn, [])
            if len(found) > 1:
                found = [j for j in found if norm_title(j["Title"]) == title][:1]
            if found:
                return found[0], "issn"
        found = by_title.get(title, []) if title else []
        if len(found) == 1:
            return found[0], "title"
        return None, "ambiguous" if found else "none"

    count, old = collections.Counter(), 0
    with open(a.out, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["hal_docid", "hal_title", "hal_issn", "hal_eissn", "hal_status", "method",
                    "same_title", "scimago_id", "scimago_title", "quartile", "sjr"])
        for d in hal:
            j, method = match(d)
            count[method] += 1
            old += first(d.get("title_s")) in exact
            row = [first(d.get(k)) for k in ("docid", "title_s", "issn_s", "eissn_s", "valid_s")] + [method]
            if j:
                quartile = next((q for _, q in j["Categories"] if q), "")
                same = norm_title(d.get("title_s")) == norm_title(j["Title"])
                row += [int(same), j["Sourceid"], j["Title"], quartile, j["SJR"]]
            w.writerow(row + [""] * (11 - len(row)))

    n = len(hal) or 1
    print(f"{len(hal)} revues HAL -> {a.out}")
    print(f"  ancien plugin (titre exact) : {old} ({old / n:.1%})")
    for m in ("issn", "title", "ambiguous", "none"):
        print(f"  {m:<10}: {count[m]} ({count[m] / n:.1%})")


if __name__ == "__main__":
    main()
