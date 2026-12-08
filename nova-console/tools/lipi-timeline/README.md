# Lipi OS script timeline — how the data is built

`lib/lipi-timeline.json` comes from:

1. `scripts.tsv` — one row per script (all of ISO 15924 / Unicode 18 except special codes and style variants, plus proto-writing, undeciphered and unencoded scripts as `x-…` codes): family, parent, first and last year of use (editorial, approximate), status, region, and key places (English Wikipedia titles).
2. Wikidata (CC0): `q1.rq` gives each ISO 15924 script's Wikidata item, inception and parent (kept as `wikidataYears` for comparison); `q3.rq` gives every item with a writing system (P282) and coordinates (own P625, findspot P189 or location P276). Language items are dropped, leaving the object layer.
3. The key places are looked up by their English Wikipedia title on Wikidata for coordinates; the findspot (P189) or place of making (P1071) is used for objects without coordinates. `curated.py` holds hand-set dates for key objects and hand-set coordinates where Wikidata had none (`coordSrc: "editorial"` — to check).
4. `lib/lipi-world-land.json` is Natural Earth 1:110m land (public domain) projected as `x=(lon+180)*2, y=(90-lat)*2`.

Run: download `Scripts.txt` and `iso15924.txt` from unicode.org, run the two queries against https://query.wikidata.org/sparql into `q1.json` / `q3.json`, then `python3 build.py`.
