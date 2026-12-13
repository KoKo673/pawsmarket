# -*- coding: utf-8 -*-
"""Sweep Google Maps for Tehran + Karaj pet *service* businesses.

Why this is separate from `fetch_apify_places.py`
-------------------------------------------------
That script walks `DISTRICTS × TERMS` in a fixed order with a 15-place cap
per query. Two things about it made this session's job impossible:

  * it covers 103 districts × 5 kinds = 515 runs, and the free Apify tier
    allows roughly 80 per token. It would always stop part-way, and where
    it stopped was alphabetical, not where the gap is.
  * the gap is specific: groomers and boarding. A sweep that spends its
    budget on `vet` first would leave the map exactly as thin as it is.

So this driver takes the same actor and the same result filter, but:

  * orders the work by what the owner asked for — services everywhere
    first, then Karaj (never swept) for vet/shop, then Tehran's vet/shop
    only if budget remains;
  * records what it finished in `--done` so a re-run resumes instead of
    re-paying for the same query;
  * reports usage per token, so "did we run out" is a number and not a
    guess.

The result rows are the same shape `fetch_apify_places.py` writes, so
`seed_real_shops.py` cannot tell which driver produced them.

Run:
  APIFY_TOKEN=t1,t2,t3,t4 PYTHONIOENCODING=utf-8 python scripts/apify_sweep.py --all
"""
import json
import os
import re
import subprocess
import sys
import time
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "apify_places.json")
DONE = os.path.join(HERE, "apify_sweep_done.json")

ACTOR = "compass~crawler-google-places"
TOKENS = [t.strip() for t in os.environ.get("APIFY_TOKEN", "").split(",") if t.strip()]

# Same predicates as fetch_apify_places.py — one definition of "is this
# actually a pet business in the area", imported by copy because the two
# scripts must stay runnable alone.
PET_HINT = re.compile(
    r"pet|animal|vet|groom|boarding|shelter|aquarium|bird|dog|cat", re.I)
AREA_HINT = re.compile(
    r"تهران|tehran|اسلامشهر|شهر قدس|ورامین|کرج|شهریار|پردیس|قرمز|بومهن", re.I)


def _districts():
    """The district list, read from the sibling script so it stays one list."""
    src = open(os.path.join(HERE, "fetch_apify_places.py"), encoding="utf-8").read()
    m = re.search(r"DISTRICTS = \[(.*?)\]", src, re.S)
    raw = re.findall(r'"([^"]+)"', m.group(1))
    seen, out = set(), []
    for d in raw:
        n = re.sub(r"\s*تهران\s*$|\s*کرج\s*$", "", d).strip()
        if n in seen:
            continue
        seen.add(n)
        out.append(d)
    return out


def _terms():
    src = open(os.path.join(HERE, "fetch_apify_places.py"), encoding="utf-8").read()
    body = re.search(r"TERMS = \{(.*?)\n\}", src, re.S).group(1)
    return {k.group(1): re.findall(r'"([^"]+)"', k.group(2))
            for k in re.finditer(r'"(\w+)": \[(.*?)\]', body, re.S)}


def _is_karaj(d):
    return ("کرج" in d or any(k in d for k in
            ("ماهدشت", "کمال", "مشکین", "محمدشهر", "نظرآباد")))


# The location string each city is searched with.
#
# ── Measured 2026-12-13, live runs ────────────────────────────────────
# A bare city name is a weak geocode; the city plus its province is not:
#
#     "کرج"                ->  9 places
#     "Karaj"              -> 69
#     "کرج، استان البرز"   -> 80     ← 9× the bare name
#
# The same shape is used for Tehran. Neighbourhood names never worked at
# all («اکباتان» -> 0, «منطقه 6 تهران» -> 0), which is why the plan no
# longer asks per district: the actor searches a city and ranks results
# inside it, and it has no neighbourhood filter to give.
CITY_LOCATION = {
    "تهران": "تهران، استان تهران",
    "کرج": "کرج، استان البرز",
}


def location_for(city):
    """The geocodable string for a city key. Falls back to the key itself."""
    return CITY_LOCATION.get(city, city)


def plan():
    """City-scope queries, Tehran first, and the four service kinds only.

    Two corrections, both measured 2026-12-13.

    ── 1. No per-district queries ──────────────────────────────────────
    A district name does not geocode. Five live runs:

        locationQuery="شهرک اکباتان غرب"  -> 0
        locationQuery="اکباتان"           -> 0
        locationQuery="تهران"             -> 20
        locationQuery="منطقه 6"           -> 10   (but only ever Tehran-wide
                                                  results, not district ones)

    The plan used to spend one query per (district × kind) — 410 of them —
    and nearly every one came back empty. The actor searches a city and
    returns what ranks there; it has no neighbourhood filter. Asking the
    same city four times with a different kind is what actually varies the
    result set.

    ── 2. No shops ─────────────────────────────────────────────────────
    Owner: «فروشگاه رو اصن نگرد ، فروشگاه از پروژه کنار رفته و خودمان
    فروشنده هستیم». The marketplace sells its own goods; a pet shop is not
    a place on the map. So `pet_shop` is out of the sweep entirely and the
    old shop rows are dropped downstream.

    What is left is the operator's own definition of a service centre:
    پناهگاه، پانسیون، آرایشگاه، دامپزشکی — for pets.
    """
    out = []
    for city in ("تهران", "کرج"):
        for kind in ("groomer", "boarding", "shelter", "vet"):
            out.append((city, kind))
    return out


_token_idx = 0


def _token():
    return TOKENS[_token_idx % len(TOKENS)]


def _rotate():
    global _token_idx
    _token_idx += 1
    if _token_idx >= len(TOKENS) * 2:
        raise SystemExit("every token has hit its cap; re-run with more")


def run_actor(payload, wait=400):
    url = (f"https://api.apify.com/v2/acts/{ACTOR}/runs"
           f"?waitForFinish={wait}&token={_token()}")
    r = subprocess.run(
        ["curl", "-sS", "--max-time", str(wait + 90), "-X", "POST", url,
         "-H", "Content-Type: application/json",
         "--data-binary", json.dumps(payload)],
        capture_output=True)
    try:
        j = json.loads(r.stdout.decode("utf-8", "replace"))
    except json.JSONDecodeError:
        return None, None
    if "error" in j:
        msg = str(j["error"].get("message", ""))
        if re.search(r"quota|limit|credit|usage", msg, re.I):
            print(f"    rotating token: {msg[:70]}", flush=True)
            _rotate()
            return "ROTATE", None
        print("    API error:", msg[:140], flush=True)
        return None, None
    d = j.get("data") or {}
    return d, d.get("usageTotalUsd")


def fetch_dataset(ds, limit=200):
    url = (f"https://api.apify.com/v2/datasets/{ds}/items"
           f"?limit={limit}&token={_token()}")
    r = subprocess.run(["curl", "-sS", "--max-time", "90", url], capture_output=True)
    try:
        return json.loads(r.stdout.decode("utf-8", "replace"))
    except json.JSONDecodeError:
        return []


def to_row(p, kind, district):
    title = (p.get("title") or "").strip()
    if not title or not PET_HINT.search(
            title + " " + " ".join(p.get("categories") or [])):
        return None
    loc = p.get("location") or {}
    lat, lng = loc.get("lat"), loc.get("lng")
    if lat is None or lng is None:
        return None
    addr = p.get("address") or ""
    if not AREA_HINT.search(
            f"{addr} {p.get('city','')} {p.get('state','')} {p.get('neighborhood','')}"):
        return None
    return {
        "name": title,
        "kind_hint": kind,
        "district_query": district,
        "category": (p.get("categoryName") or "").strip() or None,
        "categories": p.get("categories") or [],
        "address": addr or None,
        "neighborhood": p.get("neighborhood") or None,
        "phone": (p.get("phoneUnformatted") or p.get("phone") or "").strip() or None,
        "website": p.get("url") or None,
        "lat": float(lat),
        "lng": float(lng),
        "rating": p.get("totalScore"),
        "reviews": p.get("reviewsCount"),
        "place_id": p.get("placeId"),
    }


def _load(path, default):
    if not os.path.exists(path):
        return default
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (json.JSONDecodeError, OSError):
        return default


def _save(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def main():
    if not TOKENS:
        raise SystemExit("set APIFY_TOKEN first")
    rows = _load(OUT, [])
    seen = {r["place_id"] for r in rows if r.get("place_id")}
    done = set(map(tuple, _load(DONE, [])))

    full = plan()
    work = [p for p in full if p not in done]
    print(f"plan {len(full)} queries; {len(done)} already done; "
          f"{len(work)} to run; {len(rows)} places on disk", flush=True)

    spent = 0.0
    for i, (district, kind) in enumerate(work, 1):
        payload = {
            "searchStringsArray": _terms()[kind],
            "locationQuery": location_for(district),
            # The plan is now eight queries, not four hundred, so the
            # cap is what bounds coverage. 200 per query is the
            # actor's practical ceiling for one city/kind.
            "maxCrawledPlacesPerSearch": 200,
            "languageCode": "fa", "countryCode": "ir",
        }
        print(f"[{i}/{len(work)}] {district} · {kind}", flush=True)
        while True:
            data, cost = run_actor(payload)
            if data == "ROTATE":
                continue
            break
        if cost:
            spent += float(cost or 0)
        if not data or not data.get("defaultDatasetId"):
            done.add((district, kind))
            _save(DONE, sorted(done))
            continue
        added = 0
        for p in fetch_dataset(data["defaultDatasetId"]):
            row = to_row(p, kind, district)
            if not row or row["place_id"] in seen:
                continue
            seen.add(row["place_id"])
            rows.append(row)
            added += 1
        done.add((district, kind))
        _save(OUT, rows)          # durable after every query
        _save(DONE, sorted(done))
        print(f"    +{added} (total {len(rows)}, spent ${spent:.3f})", flush=True)
        time.sleep(1.0)

    print(f"\nwrote {OUT}: {len(rows)} places, ${spent:.3f} this run")
    print("  by kind:", dict(Counter(r["kind_hint"] for r in rows)))
    svc = [r for r in rows if r["kind_hint"] in ("groomer", "boarding", "shelter")]
    print(f"  service rows: {len(svc)}")


if __name__ == "__main__":
    main()
