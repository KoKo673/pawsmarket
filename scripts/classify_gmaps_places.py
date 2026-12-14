# -*- coding: utf-8 -*-
"""Classify a Maps result by what the business CALLS ITSELF, not by the search term.

Why this file exists — the mistake it prevents, made twice
---------------------------------------------------------
Twice now a collector has taken the category from the query that found a
place rather than from the place. The first time, on Divar, «خانه حیوانات»
returned bird cages and every one was filed as a shelter. The second time,
on Maps, a «پانسیون حیوانات» search returned «پت شاپ احسان» and «مجله
دنیای حیوانات», and both went in as boarding.

The search term says what WE asked for. The name says what the business IS.
Only one of those belongs in the `category` column.

The rule, in order:
  1. a word in the NAME that only one category uses («آرایش»/«گرومینگ»
     → groomer, «پانسیون»/«هتل» → boarding, «پناهگاه» → shelter,
     «دامپزشکی»/«کلینیک» → vet)
  2. if the name says nothing, the search kind — but ONLY for kinds where
     the term is specific (groomer, boarding); never for vet, whose term
     returns every pet shop too
  3. otherwise: not a service centre, drop it

What gets dropped outright: shops («پت شاپ»), publications («مجله»),
sales («فروش»), and any name that is a bare place-name («Karaj»).
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "gmaps_places.json")
OUT = os.path.join(HERE, "gmaps_places_clean.json")

# Names that are not a service centre of any kind.
NOT_A_SERVICE = re.compile(
    r"پت\s*شاپ|پت\s*استور|pet\s*shop|pet\s*store|فروش|خرید|مجله|مگ|"
    r"آموزش|استخدام|خدمات\s+در\s+محل|درمنزل|لوازم|اکسسوری\s*فروشی", re.I)

# A name that is only a city or a district is not a business name.
BARE_PLACE = re.compile(r"^(تهران|کرج|Karaj|Tehran|ایران)\s*$", re.I)

# A business that says in its own name it is NOT a shelter is not one.
# «پت اسکایلوس خشایار هداوندی فرد (پناهگاه نیستیم)» came back for a
# «پناهگاه حیوانات» search and, without this, would have been filed as a
# shelter — the business telling us the opposite of what the query assumed.
SELF_DENIAL = re.compile(r"نیستیم|نیست\b|نمی\s*باشیم", re.I)

# Bird and fish shops are not one of the four service categories — they sell
# livestock, which the marketplace does not carry.
LIVESTOCK = re.compile(r"فنچ|قناری|طوطی|کبوتر|مرغ|ماهی\s*فروشی|پرنده\s*فروشی", re.I)

RULES = [
    # Arabic kaf «ك» and Arabic yeh «ي» are the same letters as Persian ک/ی,
    # and Iranian keyboards produce both. «كلينيك دامپزشكي اوپال» — spelled
    # with Arabic letters — was filed as a groomer because every pattern
    # below is written in Persian. The fix is one fold, up front, not a
    # second copy of every rule.
    ("groomer",  re.compile(r"آرایش|گروم|گرومینگ|groom|استایل|شستشو|شیوک|اصلاح\s*مو", re.I)),
    ("boarding", re.compile(r"پانسیون|هتل|پنومی|boarding|نگهداری", re.I)),
    ("shelter",  re.compile(r"پناهگاه|پرورشگاه|خانه\s*حیوانات|rescue|shelter", re.I)),
    ("vet",      re.compile(r"دامپزشک|کلینیک|بیمارستان|vet|clinic|hospital|درمانگاه", re.I)),
]


def _fold(s):
    """Arabic kaf/yeh to Persian, so one pattern covers both spellings."""
    return (s or "").replace("\u0643", "\u06a9").replace("\u064a", "\u06cc").replace("\u0649", "\u06cc")


def category_of(row):
    name = _fold((row.get("name") or "").strip())
    if not name or BARE_PLACE.match(name):
        return None
    if NOT_A_SERVICE.search(name):
        return None
    if SELF_DENIAL.search(name):
        return None
    if LIVESTOCK.search(name):
        return None
    for cat, rx in RULES:
        if rx.search(name):
            return cat
    # The name says nothing specific. Trust the search term only where the
    # term itself is unambiguous — a «پانسیون حیوانات» search that returns a
    # nameless business is very likely a boarding place; a «دامپزشکی» search
    # is not evidence of a vet, because it returns every pet shop too.
    kind = (row.get("kind") or "").strip()
    if kind in ("groomer", "boarding", "shelter"):
        return kind
    return None


def main():
    rows = json.load(open(SRC, encoding="utf-8"))
    out, dropped = [], 0
    for r in rows:
        cat = category_of(r)
        if not cat:
            dropped += 1
            continue
        out.append({**r, "category": cat, "kind_hint": cat,
                    "address": r.get("city") or "",
                    "phone": None, "website": None,
                    "rating": None, "reviews": None,
                    "source": "google-maps-web"})
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    from collections import Counter
    print(f"{len(rows)} → {len(out)} kept ({dropped} dropped as non-service)")
    print("  by category:", dict(Counter(r["category"] for r in out)))
    print("  by city:", dict(Counter(r["city"] for r in out)))


if __name__ == "__main__":
    main()
