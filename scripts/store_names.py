# -*- coding: utf-8 -*-
"""Name comparison for the store merge, with no database dependency.

Split out of `merge_stores_additive.py` so the rules can be tested without
a running Postgres — the script imports `app.db` at module level, and the
duplicate rule is the part that has actually gone wrong.

The rule that mattered: «کلینیک دامپزشکی حیوانات» and «دامپزشکی کلینیک
حیوانات» are one clinic 17 m apart. Comparing by "one name contains the
other" missed it, because neither string contains the other when the words
are merely reordered. Google lists a business under either order, so the
comparison is order-blind.
"""
import math
import re


def hav(a, b):
    """Great-circle distance in km."""
    R = 6371.0
    la1, lo1 = math.radians(a[0]), math.radians(a[1])
    la2, lo2 = math.radians(b[0]), math.radians(b[1])
    d = (math.sin((la2 - la1) / 2) ** 2
         + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2)
    return 2 * R * math.asin(math.sqrt(d))


def norm(name):
    """Arabic kaf/yeh to Persian, and strip the brackets Google adds."""
    n = (name or "").strip().strip("[]() «»")
    return n.replace("ي", "ی").replace("ك", "ک")


def name_key(name):
    """The name's words, sorted — order-blind, case-blind, space-blind.

    Two businesses with the same word set are the same business. Names that
    merely share words are not: «آرایشگاه حیوانات خانگی» and «آرایشگاه
    حیوانات خانگی امین» are different groomers in the same neighbourhood,
    and sorting keeps them apart because one has a word the other does not.
    """
    return " ".join(sorted(norm(name).lower().split()))


def is_twin(candidate_name, candidate_lat, candidate_lng,
            existing_name, existing_lat, existing_lng, radius_km=0.06):
    """True when the candidate is the same business as the existing row.

    Distance is always required — a name alone does not make a twin. «پانسیون
    گربه» exists in Tehran and in Karaj; merging them would delete a real
    business from the other city. (The first version of this function
    returned True on an exact name match regardless of distance, which the
    test for exactly that case caught.)

    Within `radius_km`, an exact or order-blind name match is enough.
    Beyond that, the names must also share a containment relationship.
    """
    if hav((candidate_lat, candidate_lng),
           (existing_lat, existing_lng)) >= radius_km:
        return False
    if norm(candidate_name) == norm(existing_name):
        return True
    if name_key(candidate_name) == name_key(existing_name):
        return True
    cand = norm(candidate_name)
    have = norm(existing_name)
    return cand in have or have in cand
