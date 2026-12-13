# -*- coding: utf-8 -*-
"""apify_places.json (raw sweep) → apify_places_clean.json (what the seeder reads).

Why this step exists
--------------------
`seed_real_shops.py` does not read the sweep's own output. It reads
`apify_places_clean.json`, whose shape is different in three ways that
matter:

  * **`category` is the store category** (`vet`/`groomer`/`boarding`/
    `shelter`/`shop`), not Google's English `categoryName`. The seeder
    branches on this to decide which section of the site a business
    appears under, so leaving "Pet store" here would file every groomer
    as a shop — which is exactly the thin map the owner is looking at.
  * **`google_category` keeps the original** so nothing is lost.
  * **plus-code addresses are dropped.** Google returns things like
    "Tehran Province, Tehran, …, QCQ2+4J9, Iran" for businesses with no
    street address. Showing that on a card is worse than showing nothing,
    and the seeder replaces the empty value with the city name.

`kind_hint` is the search term that found the place, which is a better
category signal than Google's own label: a «پانسیون حیوانات» search that
returns a listing Google files under "Pet store" is still a boarding
business, and the Iranian rescue vocabulary already depends on that (see
TERMS in fetch_apify_places.py).

Run:  PYTHONIOENCODING=utf-8 python scripts/clean_apify_places.py
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "apify_places.json")
OUT = os.path.join(HERE, "apify_places_clean.json")

# A Google plus-code is a short token with a + in the middle, e.g. QCQ2+4J9.
PLUS_CODE = re.compile(r"\b[A-Z0-9]{4}\+[A-Z0-9]{2,3}\b")

# The four service categories. `shop` is deliberately absent: the
# marketplace sells its own goods, so a pet shop is not a place on this
# map («فروشگاه از پروژه کنار رفته و خودمان فروشنده هستیم»). Anything the
# classifier cannot place as one of these four is dropped rather than
# filed as a shop — a wrong row on a services map is worse than a missing
# one, because it sends a customer to a place that cannot serve them.
VALID = ("vet", "groomer", "boarding", "shelter")


def category_of(row):
    """The store category — Google's own label first, the search term only as a fallback.

    ── Why Google wins, measured 2026-12-13 ───────────────────────────
    The first version of this function trusted `kind_hint`, on the
    reasoning that it is what the business answered to when searched.
    That was wrong, and it is the same defect the owner had already
    spotted in the live map: a «پناهگاه حیوانات» search returns pet shops,
    and every row it returned then carried `shelter`. Measured on a real
    sweep shard:

        50 rows labelled shelter
        Zivanplus PetShop   | Pet store
        Pet Kharid          | Pet supply store
        DNA pet clinic      | Pet supply store
        پلی کلینیک پتسار     | Veterinarian

    Zero of the first eight were shelters. `kind_hint` records *what we
    asked for*, which is a property of our query, not of the business.

    So the order is: Google's category when it discriminates (a vet is a
    vet, a groomer is a groomer), then a name check for the vocabulary
    Google lacks (Iranian rescues call themselves پرورشگاه / دهکده, and
    Google files them under "Pet store"), then the search term, then shop.
    """
    g = (row.get("category") or "").lower()
    name = (row.get("name") or "")

    # Google's label is authoritative where it names a medical or grooming
    # business — it has dedicated categories for both.
    if "veterinar" in g:
        return "vet"
    if "groom" in g:
        return "groomer"
    if "boarding" in g or "pet hotel" in g:
        return "boarding"
    if "shelter" in g or "animal rescue" in g:
        return "shelter"

    # Iranian rescues are not registered under a Google shelter category;
    # they name themselves. These words are how they appear in the wild —
    # see the same vocabulary in fetch_apify_places.py's TERMS.
    if re.search(r"پناهگاه|پرورشگاه|دهکده|خانه حیوانات|خانه‌ی حیوانات|"
                 r"باغ حیوانات|باغ‌حیوانات|توانبخشی|بی سرپرست|"
                 r"rescue|shelter", name, re.I):
        return "shelter"

    # A grooming-only term is a real signal when Google says nothing more
    # specific than "Pet store", and it is the one hint worth keeping: a
    # business that appears for «آرایشگاه حیوانات» and is labelled only
    # "pet store" almost always is one, because Google has no groomer
    # category in Iran.
    hint = (row.get("kind_hint") or "").strip()
    if hint == "groomer" and ("groom" in name.lower() or
                              re.search(r"آرایش|استایل|شیوک", name)):
        return "groomer"
    if hint == "boarding" and re.search(r"پانسیون|هتل|پنومی", name, re.I):
        return "boarding"

    # Nothing else qualifies. Returning 'shop' here is what put 592
    # pet shops in a service-centre file; the caller drops None.
    return None


# ── Only animal businesses ───────────────────────────────────────────────
# The operator's definition (2026-12-13): the four service categories are
# «پناهگاه حیوانات خانگی، پانسیون حیوانات خانگی، آرایشگاه حیوانات خانگی،
# دامپزشکی حیوانات خانگی» — all four about pets.
#
# `seed_real_shops.is_pet_business` already rejects human salons, but the
# Apify rows never go through it: they are merged in separately. A Google
# «آرایشگاه حیوانات خانگی» search still returns «آرایشگاه مردانه» for shops
# whose category Google files loosely, so this path needs its own guard.
# Measured on the 1,068 rows collected so far: zero human salons — the
# guard is here so it stays zero when the sweep widens.
_HUMAN_SALON = re.compile(
    r"آرایشگاه\s*(مردانه|زنانه|آقایان|خانم‌?ها)?\s*$"
    r"|سالن\s*(زیبایی|آرایش)"
    r"|آرایشی\s*و\s*بهداشتی"
    r"|آموزشگاه\s*آرایش"
    r"|\b(barbershop|hair\s*salon|beauty\s*salon)\b", re.I)
_ANIMAL = re.compile(
    r"حیوان|سگ|گربه|خرگوش|پرنده|همستر|ماهی|پت\b|pet|dog|cat|animal", re.I)


def is_animal_business(row):
    """True when the name is about animals — or says nothing either way.

    A bare «آرایشگاه» with no animal word is ambiguous, and ambiguous loses:
    the cost of one missing groomer is a gap on a map, the cost of one human
    barbershop is a places directory that lists the wrong business.
    """
    name = row.get("name") or ""
    if _ANIMAL.search(name):
        return True
    if _HUMAN_SALON.search(name):
        return False
    # No animal word and no human-salon marker: keep it only when Google's
    # own category is animal-specific.
    g = (row.get("google_category") or row.get("category") or "").lower()
    return bool(re.search(r"pet|animal|veterinar|groom", g))


def clean_address(addr):
    """Drop the province prefix and any plus-code; keep the usable tail."""
    if not addr:
        return None, False
    has_code = bool(PLUS_CODE.search(addr))
    a = PLUS_CODE.sub("", addr)
    # "Tehran Province, Tehran, ..." — the card already says Tehran.
    a = re.sub(r"^(Tehran Province|استان تهران)\s*,\s*", "", a, flags=re.I)
    a = re.sub(r"\s*,\s*Iran\s*$", "", a, flags=re.I)
    a = re.sub(r"\s*,\s*", "، ", a).strip(" ،,")
    return (a or None), has_code


def main():
    if not os.path.exists(SRC):
        raise SystemExit(f"missing {SRC} — run scripts/apify_sweep.py first")
    raw = json.load(open(SRC, encoding="utf-8"))
    print(f"raw: {len(raw)} places")

    out, seen = [], set()
    dropped_human = 0
    dropped_shop = 0
    for r in raw:
        name = (r.get("name") or "").strip()
        pid = r.get("place_id")
        lat, lng = r.get("lat"), r.get("lng")
        if not name or lat is None or lng is None:
            continue
        if pid and pid in seen:
            continue
        if pid:
            seen.add(pid)
        if not is_animal_business(r):
            dropped_human += 1
            continue
        cat = category_of(r)
        if not cat:
            dropped_shop += 1
            continue
        addr, is_code = clean_address(r.get("address"))
        out.append({
            "name": name,
            "category": cat,
            "google_category": r.get("category"),
            "address": addr,
            "address_is_plus_code": is_code,
            "neighborhood": r.get("neighborhood") or None,
            "phone": (r.get("phone") or "").strip() or None,
            "website": r.get("website") or None,
            "lat": float(lat),
            "lng": float(lng),
            "rating": r.get("rating"),
            "reviews": r.get("reviews") or 0,
            "place_id": pid,
            "source": "google-maps",
        })

    # One defn of each business, keyed by (name, ~80 m cell) — the same
    # proximity rule the seeder uses, so two sweeps that found the same
    # shop twice do not become two rows on the map.
    deduped, cells = [], {}
    for r in out:
        key = (r["name"].strip(" []()"),
               round(r["lat"] / 0.0008), round(r["lng"] / 0.0008))
        if key in cells:
            # keep the richer of the two: a row with a phone beats one without
            kept = cells[key]
            if not kept.get("phone") and r.get("phone"):
                kept["phone"] = r["phone"]
            if not kept.get("address") and r.get("address"):
                kept["address"] = r["address"]
            continue
        cells[key] = r
        deduped.append(r)

    tmp = OUT + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(deduped, f, ensure_ascii=False, indent=1)
    os.replace(tmp, OUT)

    from collections import Counter
    print(f"wrote {OUT}: {len(deduped)} places "
          f"(dropped {len(out) - len(deduped)} near-duplicates)")
    print("  by category:", dict(Counter(r["category"] for r in deduped)))
    print("  with phone:", sum(1 for r in deduped if r["phone"]))
    print("  with street address:", sum(1 for r in deduped if r["address"]))
    if dropped_human:
        print("  dropped as non-animal:", dropped_human)
    if dropped_shop:
        print("  dropped as not a service (shops etc):", dropped_shop)


if __name__ == "__main__":
    main()
