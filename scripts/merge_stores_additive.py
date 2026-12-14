# -*- coding: utf-8 -*-
"""Insert only the NEW places from the sweep into production, touching nothing else.

Why not run seed_real.sql
-------------------------
`seed_real_shops.py` writes a script that begins:

    BEGIN;
    DELETE FROM products; DELETE FROM stores; DELETE FROM pets;

That is correct for building a catalogue from nothing, and catastrophic
here. Production carries `store_claims` and `bookings` rows that point at
`stores.id`; a delete either fails on the foreign key or, worse, succeeds
after something cascades. And the owner's own pet rows would go with it.

The gap the owner reported is a *missing* set of businesses, not a wrong
set. So this merges: for each swept place, insert it only if no store
already sits within ~60 m with a near-identical name (the same rule the
seeder itself uses for Google/OSM twins). Existing rows are never updated
and never removed.

Run against the container:
  docker cp scripts/apify_places_clean.json  pawsmarket-backend-1:/tmp/
  docker cp scripts/merge_stores_additive.py pawsmarket-backend-1:/tmp/
  docker exec pawsmarket-backend-1 python /tmp/merge_stores_additive.py --dry-run
  ...then without --dry-run once the numbers look right.
"""
import argparse
import json
import math
import sys

sys.path.insert(0, "/app")
from app.db import run_query  # noqa: E402


def hav(a, b):
    """Great-circle distance in km."""
    R = 6371.0
    la1, lo1 = math.radians(a[0]), math.radians(a[1])
    la2, lo2 = math.radians(b[0]), math.radians(b[1])
    d = (math.sin((la2 - la1) / 2) ** 2
         + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2)
    return 2 * R * math.asin(math.sqrt(d))


def norm(name):
    return (name or "").strip().strip("[]() «»").replace("ي", "ی").replace("ك", "ک")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--file", default="/tmp/apify_places_clean.json")
    args = ap.parse_args()

    with open(args.file, encoding="utf-8") as f:
        places = json.load(f)
    print(f"places in file: {len(places)}")

    existing = run_query(
        "SELECT id, name, ST_Y(location::geometry) AS lat, "
        "       ST_X(location::geometry) AS lng, category "
        "FROM stores WHERE location IS NOT NULL", fetch=True) or []
    print(f"stores already in production: {len(existing)}")

    to_add, dupes, bad = [], 0, 0
    for p in places:
        name = norm(p.get("name"))
        if not name:
            continue
        # A row with no coordinates cannot be placed on the map, and the map
        # is the only place these rows appear — refuse rather than insert a
        # business that would never show.
        try:
            lat, lng = float(p["lat"]), float(p["lng"])
        except (KeyError, TypeError, ValueError):
            bad += 1
            continue
        # A generous box covering Tehran (35.6-35.8 N, 51.2-51.6 E) and Karaj
        # (35.8-35.9 N, 50.9-51.1 E) with margin. Anything outside is a
        # coordinate-parsing mistake — the `!3d`/`!4d` capture in the
        # collector has already produced wrong values once — not a business
        # in either city the operator asked for.
        if not (35.0 < lat < 36.5 and 50.0 < lng < 52.0):
            bad += 1
            continue
        twin = None
        for e in existing:
            en = norm(e["name"])
            if en == name:
                twin = e
                break
            # Same rule as the seeder: within 60 m AND one name contains
            # the other. Two branches of a chain 40 m apart would be one
            # row under a pure distance rule, which is why the name is
            # part of the test.
            if (en in name or name in en) and hav((lat, lng),
                                                  (e["lat"], e["lng"])) < 0.06:
                twin = e
                break
        if twin:
            dupes += 1
            continue
        to_add.append(p)

    from collections import Counter
    print(f"duplicates already present: {dupes}")
    print(f"unplaceable (no/implausible coords): {bad}")
    print(f"would insert: {len(to_add)}")
    print("  by category:", dict(Counter(p["category"] for p in to_add)))

    if args.dry_run:
        print("\ndry run — nothing written")
        return

    added = 0
    for p in to_add:
        run_query(
            "INSERT INTO stores (name, address, category, location, created_at) "
            "VALUES (%s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), now())",
            (p["name"], p.get("address") or "", p["category"],
             float(p["lng"]), float(p["lat"])),
            fetch=False)
        added += 1
    print(f"\ninserted {added} stores")


if __name__ == "__main__":
    main()
