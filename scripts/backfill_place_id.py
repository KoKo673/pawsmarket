# -*- coding: utf-8 -*-
"""Give existing stores their Google place_id, by coordinate.

Why this is needed now: the merge used to decide "is this new?" by name, and
Google lists one business both in Persian and in English. «کلینیک دامپزشکی
و پت شاپ ریواس» and «Rivas pet clinic» are 6 m apart; neither name contains
the other, so one was inserted, deleted as a duplicate, and then inserted
again — because after the delete its name was free. A name cannot identify
a business. place_id can, and the collector already captures it.

This fills the column for rows that predate it, matching a store to the
swept place within ~1.5 m. A place_id already taken means the same place is
on two rows: that pair is reported, not silently overwritten — it is a
duplicate the name rule never caught.

Run inside the backend container:
  docker exec pawsmarket-backend-1 python /tmp/backfill_place_id.py
"""
import json
import sys

sys.path.insert(0, "/app")
sys.path.insert(0, "/tmp")
from app.db import run_query  # noqa: E402
from store_names import hav  # noqa: E402

MATCH_KM = 0.0015    # ~1.5 m


def main():
    rows = json.load(open("/tmp/pids.json", encoding="utf-8"))
    stores = run_query(
        "SELECT id, name, ST_Y(location::geometry) AS lat, "
        "       ST_X(location::geometry) AS lng "
        "FROM stores WHERE location IS NOT NULL AND place_id IS NULL",
        fetch=True) or []
    print(f"stores without place_id: {len(stores)}", flush=True)

    filled = dup = 0
    dup_names = []
    for s in stores:
        best, bestd = None, 9e9
        for r in rows:
            d = hav((s["lat"], s["lng"]), (r["lat"], r["lng"]))
            if d < bestd:
                bestd, best = d, r
        if not (best and bestd < MATCH_KM):
            continue
        try:
            run_query("UPDATE stores SET place_id=%s WHERE id=%s",
                      (best["pid"], s["id"]), fetch=False)
            filled += 1
        except Exception:  # noqa: BLE001
            dup += 1
            dup_names.append((s["id"], s["name"], best["pid"]))
    print(f"filled {filled}; place_id already taken on {dup} row(s)",
          flush=True)
    for i, n, p in dup_names:
        print(f"  DUP {i} {n[:50]} {p}", flush=True)


if __name__ == "__main__":
    main()
