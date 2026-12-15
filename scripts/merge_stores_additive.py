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
import os
import sys

sys.path.insert(0, "/app")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from app.db import run_query  # noqa: E402
from store_names import hav, is_twin, norm  # noqa: E402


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
        "       ST_X(location::geometry) AS lng, category, place_id "
        "FROM stores WHERE location IS NOT NULL", fetch=True) or []
    print(f"stores already in production: {len(existing)}")
    # Identity, not a name guess. Google lists one business under both its
    # Persian and English name, and neither contains the other:
    # «کلینیک دامپزشکی و پت شاپ ریواس» and «Rivas pet clinic» are 6 m apart
    # and the name rule calls them two. Deleting the English copy and
    # re-running the insert put it straight back, because its name was no
    # longer there to clash with. place_id does not change with a name.
    known_place_ids = {e["place_id"] for e in existing if e.get("place_id")}

    to_add, dupes, bad, seen_pid = [], 0, 0, 0
    for p in places:
        name = norm(p.get("name"))
        if not name:
            continue
        pid = (p.get("place_id") or "").strip() or None
        if pid and pid in known_place_ids:
            seen_pid += 1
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
            if is_twin(name, lat, lng, e["name"], e["lat"], e["lng"]):
                twin = e
                break
        if twin:
            dupes += 1
            continue
        to_add.append(p)

    from collections import Counter
    print(f"duplicates already present: {dupes}")
    print(f"already present by place_id: {seen_pid}")
    print(f"unplaceable (no/implausible coords): {bad}")
    print(f"would insert: {len(to_add)}")
    print("  by category:", dict(Counter(p["category"] for p in to_add)))

    if args.dry_run:
        print("\ndry run — nothing written")
        return

    added = 0
    for p in to_add:
        run_query(
            "INSERT INTO stores (name, address, category, location, place_id, "
            "created_at) "
            "VALUES (%s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, now())",
            (p["name"], p.get("address") or "", p["category"],
             float(p["lng"]), float(p["lat"]),
             (p.get("place_id") or "").strip() or None),
            fetch=False)
        added += 1
        pid = (p.get("place_id") or "").strip()
        if pid:
            known_place_ids.add(pid)
    print(f"\ninserted {added} stores")


if __name__ == "__main__":
    main()
