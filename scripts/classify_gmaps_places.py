# -*- coding: utf-8 -*-
"""Classify a Maps result by what the business CALLS ITSELF, not by the search term.

Why this file exists — the mistake it prevents, made four times
-------------------------------------------------------------
Four times a collector has taken the category from the query that found a
place rather than from the place:

  * Divar: «خانه حیوانات» returned bird cages; all filed as shelter.
  * Maps round 1: «پانسیون حیوانات» returned «پت شاپ احسان» and «مجله
    دنیای حیوانات»; both filed as boarding.
  * Maps round 2: «دامپزشکی» returned every pet shop in the city.
  * Maps round 3 (measured 2026-12-14): of 251 non-vet rows, **239 — 95%
    — were decided by the search term, not the name.** That is how
    «خوابگاه دخترانه» (a girls' student dormitory) became a pet boarding
    house, «Diplomat Hair Salon» and «پیرایش مهدی» became pet groomers,
    «Pardisan Zoo» and «Tehran Birds Market» became animal shelters, and
    «District 8» became a business at all.

The search term says what WE asked for. The name says what the business IS.
Only one of those belongs in the `category` column, so the rule is:

  1. the NAME must name one of the four service categories, in Persian or
     English («آرایش»/«گرومینگ»/groom → groomer, «پانسیون»/«هتل»/hotel →
     boarding, «پناهگاه»/«خانه حیوانات»/shelter → shelter,
     «دامپزشکی»/«کلینیک»/clinic → vet);
  2. AND the name must not be something else entirely (a dormitory, a
     human barber, a school, a government office, a pharmacy counter);
  3. otherwise: no category, no insert. `kind` is never consulted.

That last line is the whole fix. A name that says nothing is not evidence.
Ten real businesses dropped is a smaller error than one dormitory filed as a
kennel — the insert is what a visitor sees, and a wrong row is worse than a
missing one.

What gets dropped outright: shops («پت شاپ»), publications («مجله»), sales
(«فروش»), livestock («فنچ»، «پرنده سرا»), zoos, and any name that is a bare
place-name or a Google placeholder («Karaj», «District 8»).
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "gmaps_places_clean.json")

# Which of the two cities a district belongs to.
#
# The sweep labels a row's city by whether «کرج» appears in the district
# name — but the district list has 100 entries of which only 14 carry it,
# so 58 unlabelled districts (قزوین، اسلامشهر، ورامین، نظرآباد …) were
# silently stamped «تهران». Two of those are not even in Tehran province.
#
# So the city is decided here, explicitly, and a district on neither list
# is dropped rather than guessed. کمالشهر، ماهدشت and محمدشهر are Karaj's
# satellite towns and belong to Karaj; شهریار، شهر قدس، اسلامشهر، ورامین،
# پردیس، قزوین and نظرآباد are separate cities and are out of scope — the
# user asked for تهران و کرج, not the whole province.
KARAJ = {
    "کرج عظیمیه", "کرج مهرشهر", "کرج گوهردشت", "کرج آزادی", "کرج جهانشهر",
    "کرج کوثرورز", "کرج سه‌راه گوهر", "کرج رج‌بیه", "کرج شاندیز",
    "کرج خیابان فردوسی", "کرج مرداویج", "کرج گوهر", "محمدشهر کرج",
    "مشکین دشت کرج", "ماهدشت", "کمال‌شهر", "مشکین‌دشت",
}
# Karaj's own satellite towns, which sit just outside the Karaj city box.
SATELLITE = {"کمال‌شهر", "ماهدشت", "محمدشهر کرج", "مشکین دشت کرج", "مشکین‌دشت"}

NOT_IN_SCOPE = {
    "قزوین", "اسلامشهر", "شهریار تهران", "شهر قدس", "ورامین", "پردیس تهران",
    "نظرآباد",
}
# «south of Tehran» is Maps' English for جنوب تهران and stays in scope. A row
# that carries a Tehran district and coordinates in Yazd — «Lizards Land» at
# 31.90 N, 54.37 E — is rejected by the coordinate box in
# merge_stores_additive.py, not by the city map.


def city_of(district, lat=None, lng=None):
    """'کرج', 'تهران', or None when the place is out of scope.

    The district name is a hint; the coordinates are the proof. Google Maps
    answers a district query with results from all over Iran — «آرایشگاه
    حیوانات خانگی تهرانپارس» returned a business at 25.07 N, 55.22 E (Dubai)
    — so the city is decided by where the place actually is:

        تهران  35.55-35.90 N, 51.10-51.65 E
        کرج    35.75-36.05 N, 50.75-51.15 E

    1227 of 1372 swept rows fall inside one of those; the other 145 do not,
    and naming them «تهران» because their search term mentioned Tehran is
    exactly the mistake that has been made four times on this project.

    `district` is still consulted for the two satellite towns whose
    coordinates sit just outside the Karaj box (کمالشهر، ماهدشت).
    """
    d = (district or "").strip()
    if d in NOT_IN_SCOPE:
        return None
    if lat is not None and lng is not None:
        if 35.75 < lat < 36.05 and 50.75 < lng < 51.15:
            return "کرج"
        if 35.55 < lat < 35.90 and 51.10 < lng < 51.65:
            return "تهران"
        # Outside both boxes. کمالشهر and ماهدشت are Karaj's satellite towns
        # and sit just beyond the city box, so they keep their city — but
        # ONLY those two, and only within their own small box. Trusting the
        # district name alone let «کرج شاندیز» keep a business at 35.93 N,
        # 50.62 E, which is 35 km west of Karaj and not in it.
        if d in SATELLITE and 35.55 < lat < 35.95 and 50.55 < lng < 51.05:
            return "کرج"
        return None
    if d in KARAJ or "کرج" in d:
        return "کرج"
    return "تهران"


# Names that are not a service centre of any kind.
NOT_A_SERVICE = re.compile(
    r"پت\s*شاپ|پت\s*استور|pet\s*shop|pet\s*store|فروش|خرید|مجله|مگ\b|"
    r"آموزش|استخدام|خدمات\s+در\s+محل|درمنزل|لوازم|اکسسوری\s*فروشی|"
    # pet shops written as one word, which the spaced pattern misses
    r"پتشاپ|پت‌شاپ|petland|"
    # publications and pharmacies
    r"pharmacy|داروخانه|"
    # stock of animals, not a service
    r"پرنده\s*سرا|پرنده\s*فروشی|ماهی\s*فروشی|فنچ|قناری|طوطی|کبوتر|"
    # zoos and wildlife parks are not a shelter that rehomes pets
    r"\bzoo\b|باغ\s*وحش|پارک\s*وحش|wildlife|mellat\s*park\s*wild", re.I)

# A business that says in its own name it is NOT a shelter is not one.
# «پت اسکایلوس خشایار هداوندی فرد (پناهگاه نیستیم)» came back for a
# «پناهگاه حیوانات» search.
SELF_DENIAL = re.compile(r"نیستیم|نیست\b|نمی\s*باشیم", re.I)

# Names that prove the business is about people or about something other
# than pet care, even when a category word is also present. «سالن ارایشگاه
# مردانه» is a men's barbershop; «خوابگاه» is a dormitory; «مطالعاتی» is a
# cram school; «اداره» is a government office.
NOT_AN_ANIMAL_BUSINESS = re.compile(
    r"خوابگاه|دانشکده|دانشگاه|دبیرستان|مدرسه\b|دانش‌آموز|مطالعاتی|"
    r"مردانه|زنانه|دخترانه|پسرانه|آقایان|بانوان|خانم‌ها|"
    r"پیرایش|آرایشگاه\s*مردانه|hair\s*salon|barber\s*shop|"
    r"dormitory|university|college|school", re.I)

# A government office or a trade body is not a clinic that treats animals.
# «اداره دامپزشکی شهر تهران» is the provincial authority; «نظام دامپزشکی
# استان تهران» / «Tehran Veterinary Council» is the professional council
# that licenses vets. A visitor cannot bring a cat to either. This guard
# outranks even an explicit «دامپزشکی», because no clinic is an اداره or a
# نظام — و «نظام» was missing here, which is how the council reached the map.
GOVERNMENT = re.compile(r"اداره|سازمان|نظام\s*دامپزشک|شهرداری|وزارت|"
                        r"فرمانداری|شورای|انجمن|اتحادیه|"
                        r"authority|ministry|municipal|organization|"
                        r"organisation|inspection|council|association",
                        re.I)

# A mobile vet is a real service, but «دامپزشکی سیار» on its own is not a
# business — it is the category typed into a name field. A bookmarkable
# listing needs who is coming: «دامپزشکی سیار دکتر رضایی» is fine,
# «دامپزشکی سیار» is not. Dropped only when nothing names the provider.
# Only the vet case, and only when nothing else is in the name. A groomer
# called «آرایشگاه حیوانات خانگی» is unhelpful but real and already on the
# map; «دامپزشکی سیار» carries no provider at all, which is why the
# screenshot showed a shop badge, «۰ vote» and no phone.
BARE_SERVICE_NAME = re.compile(
    r"^(دامپزشکی|کلینیک\s*دامپزشکی|بیمارستان\s*دامپزشکی|دامپزشک)"
    r"(\s*(سیار|درمانگاه|حیوانات|خانگی|تهران|کرج))*\s*$", re.I)

# A faculty is a department, not a clinic: «Faculty of Veterinary Medicine,
# University of Tehran» has no waiting room a pet owner can visit. But
# «بیمارستان آموزشی … دامپزشکی دانشگاه آزاد» IS a teaching hospital, and
# «کلینیک دامپزشکی دانشگاه تهران» is the university's clinic — both are
# open. The distinction is whether the name also names a hospital or clinic.
ACADEMIC = re.compile(r"faculty|دانشکده|department\s+of|گروه\s+", re.I)
CLINIC_WORD = re.compile(r"کلینیک|بیمارستان|clinic|hospital|درمانگاه|"
                         r"مرکز\s*درمان", re.I)

# The animal context must be present somewhere for a category word to mean
# what it looks like. «کلینیک وفا» and «کلینیک دامپزشکی شهرک» both say
# clinic; only the second says what kind. «پرندگان» carries no «ه», so the
# singular pattern missed «کلینیک تخصصی پرندگان مرکزی» — the plural is a
# separate spelling, not a suffix. «veterinary» likewise does not match a
# bare «vet\b», because the letter after «vet» is «e».
ANIMAL = re.compile(
    r"حیوان|دامپزشک|دامپزشکی|پت\b|پت‌|pet\b|سگ|گربه|پرنده|پرندگان|"
    r"خرگوش|vhf|veterinar|animal|کلبه\s*حیوانات", re.I)

# A name that says «دامپزشکی» outright is a vet clinic whatever else it is
# called — «کلینیک دامپزشکی دانشگاه تهران» is the university's vet hospital,
# a real clinic, and the generic university guard must not swallow it.
EXPLICIT_VET = re.compile(r"دامپزشک|دامپزشکی|veterinar", re.I)

# A veterinary pharmacy sells medicine; it is not a clinic that treats an
# animal. «داروخانه دامپزشکی نوین فارماوت» belongs to neither table.
PHARMACY = re.compile(r"داروخانه|pharmacy", re.I)

# Words that only a pet groomer uses — no human barber calls itself a
# «گرومینگ» or a «groomer». So these count as animal context on their own.
EXPLICIT_GROOM = re.compile(r"گرومینگ|گرومر|grooming|groomer", re.I)

RULES = [
    # Arabic kaf «ك» and Arabic yeh «ي» are the same letters as Persian ک/ی,
    # and Iranian keyboards produce both. «كلينيك دامپزشكي اوپال» — spelled
    # with Arabic letters — was filed as a groomer because every pattern
    # below is written in Persian. The fix is one fold, up front.
    # «ارایش» without the second alef is how half of Tehran spells it.
    ("groomer",  re.compile(r"آرایش|ارایش|گروم|گرومینگ|groom|استایل|"
                           r"شستشو|شیوک|اصلاح\s*مو", re.I)),
    ("boarding", re.compile(r"پانسیون|هتل|پنومی|boarding|نگهداری\s*حیوان", re.I)),
    # «کلبه حیوانات» (animal cottage) is how several Tehran shelters name
    # themselves — دروس، شهرری، فرمانیه — and the original pattern missed
    # all of them. It is animal-bearing on its own, so it needs no separate
    # ANIMAL check either; it is listed here.
    ("shelter",  re.compile(r"پناهگاه|پرورشگاه|خانه\s*حیوانات|کلبه\s*حیوانات|"
                            r"rescue|shelter", re.I)),
    ("vet",      re.compile(r"دامپزشک|کلینیک|بیمارستان|vet\b|clinic|hospital|درمانگاه", re.I)),
]

# A boarding name that is a hotel must also say it boards animals; «هتل
# پرشین» alone is a hotel for people more often than for pets.
HOTEL = re.compile(r"هتل|hotel", re.I)


def _fold(s):
    """Arabic kaf/yeh to Persian, so one pattern covers both spellings."""
    return (s or "").replace("ك", "ک").replace("ي", "ی").replace("ى", "ی")


def category_of(row):
    # Out-of-scope places are dropped before anything else: a real grooming
    # business in Isfahan is still not a Tehran service centre, however the
    # search term that found it was worded.
    if city_of(row.get("district"), row.get("lat"), row.get("lng")) is None:
        return None
    name = _fold((row.get("name") or "").strip())
    if not name:
        return None
    if SELF_DENIAL.search(name):
        return None
    if GOVERNMENT.search(name):
        return None
    if ACADEMIC.search(name) and not CLINIC_WORD.search(name):
        return None

    # Before anything else: a name that is only the category is not a
    # business. «دامپزشکی سیار» appeared on the map as a listing with no
    # provider, no phone and the address «منطقه ۱۱» — nothing to click
    # through to. The named version, «دامپزشکی سیار دکتر رضایی», is kept.
    if BARE_SERVICE_NAME.match(name):
        return None

    # «کلینیک دامپزشکی و پت شاپ فراپت» is a clinic that also sells food —
    # sixteen such names were being thrown away by the shop guard below,
    # ten of them real veterinary clinics. An explicit veterinary word is
    # the stronger signal, so it is settled before the shop guard runs.
    # A veterinary pharmacy is not a clinic, though: it dispenses medicine.
    if EXPLICIT_VET.search(name):
        if PHARMACY.search(name):
            return None
        return "vet"

    if NOT_A_SERVICE.search(name):
        return None

    if NOT_AN_ANIMAL_BUSINESS.search(name):
        return None
    for cat, rx in RULES:
        if not rx.search(name):
            continue
        # A category word is necessary but not sufficient. Every category
        # needs animal context to mean what it looks like: «پانسیون» alone
        # is a cram school or a girls' hostel, «کلینیک» alone is a human
        # clinic, «کلبه حیوانات» carries no animal word of its own.
        # Groomer is included: «سالن ارایشگاه مردانه» and «groom barbr salon»
        # are human businesses that happen to use the same trade word. The
        # exception is the words only a pet groomer uses — «گرومینگ»/
        # grooming/groomer as a trade name, which no barber does.
        if not ANIMAL.search(name) and not EXPLICIT_GROOM.search(name):
            continue
        # A hotel must also say it boards animals; «هتل پرشین» on its own is
        # a hotel for people more often than for pets.
        if cat == "boarding" and HOTEL.search(name) and not ANIMAL.search(name):
            continue
        return cat
    # The name said nothing. The search term is not evidence — see the
    # docstring: trusting it is what produced a dormitory full of pets.
    return None


def load(paths):
    """Read every slice file and de-duplicate by place_id.

    The sweep can run as several slices at once (one browser each). The same
    business can legitimately appear in two neighbouring districts' searches,
    so the join happens here rather than relying on the slices being disjoint.
    The first occurrence wins; the slice files are identical in shape.
    """
    rows, seen = [], set()
    for p in paths:
        if not os.path.exists(p):
            continue
        for r in json.load(open(p, encoding="utf-8")):
            pid = r.get("place_id")
            if pid and pid in seen:
                continue
            if pid:
                seen.add(pid)
            rows.append(r)
    return rows


def main():
    import glob
    from collections import Counter
    paths = (glob.glob(os.path.join(HERE, "gmaps_places.json")) +
             sorted(glob.glob(os.path.join(HERE, "gmaps_places.*.json"))))
    # round1 is the 111-row seed the main file resumed from — a strict subset,
    # kept only as a backup. Excluded so the count means what it says.
    paths = [p for p in paths
             if not p.endswith("_clean.json") and "round1" not in p]
    rows = load(paths)
    print(f"loaded {len(rows)} unique places from {len(paths)} file(s)")

    out, dropped = [], 0
    for r in rows:
        cat = category_of(r)
        if not cat:
            dropped += 1
            continue
        # City comes from the coordinates, not from the collector's guess.
        city = city_of(r.get("district"), r.get("lat"), r.get("lng"))
        out.append({**r, "category": cat, "kind_hint": cat,
                    "city": city,
                    "address": city or "",
                    "phone": None, "website": None,
                    "rating": None, "reviews": None,
                    "source": "google-maps-web"})
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f"{len(rows)} → {len(out)} kept ({dropped} dropped)")
    print("  by category:", dict(Counter(r["category"] for r in out)))
    print("  by city:", dict(Counter(r["city"] for r in out)))


if __name__ == "__main__":
    main()
