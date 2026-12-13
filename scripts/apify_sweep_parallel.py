# -*- coding: utf-8 -*-
"""Run apify_sweep's plan with one process per Apify token.

Why a second driver
-------------------
One query takes ~90 s (the actor boots a browser). The serial sweep managed
three queries in five minutes, so a 500-query plan was twelve hours. The
tokens are independent accounts, so the work parallelises cleanly — but the
result file must not be: four processes appending to `apify_places.json`
at once would corrupt it.

So each worker writes its OWN shard (`apify_places_part<N>.json`) and the
parent merges them at the end. A worker that dies leaves its shard intact
and the merge still succeeds.

Run:
  APIFY_TOKEN=t1,t2,t3,t4 PYTHONIOENCODING=utf-8 python scripts/apify_sweep_parallel.py
"""
import json
import os
import subprocess
import sys
import time

import apify_sweep as base

HERE = os.path.dirname(os.path.abspath(__file__))
DONE = os.path.join(HERE, "apify_sweep_done.json")


def shard_path(i):
    return os.path.join(HERE, f"apify_places_part{i}.json")


def _dataset(token, ds, limit=200):
    """Read a run's items with THIS worker's token.

    `base.fetch_dataset` reads `base._token()`, which indexes the module
    global `TOKENS` — empty inside a worker, because the parent passes the
    token through the environment rather than through the argv. That
    ZeroDivisionError cost a full run of two silent workers: the parent
    saw them exit, merged nothing, and reported success.
    """
    url = (f"https://api.apify.com/v2/datasets/{ds}/items"
           f"?limit={limit}&token={token}")
    r = subprocess.run(["curl", "-sS", "--max-time", "90", url],
                       capture_output=True)
    try:
        return json.loads(r.stdout.decode("utf-8", "replace"))
    except json.JSONDecodeError:
        return []


def worker(token, work, idx):
    """Fetch one shard's worth of queries with one token."""
    out = []
    seen = set()
    spent = 0.0
    for n, (district, kind) in enumerate(work, 1):
        payload = {
            "searchStringsArray": base._terms()[kind],
            "locationQuery": base.location_for(district),
            # The plan is now eight queries, not four hundred, so the
            # cap is what bounds coverage. 200 per query is the
            # actor's practical ceiling for one city/kind.
            "maxCrawledPlacesPerSearch": 200,
            "languageCode": "fa", "countryCode": "ir",
        }
        url = (f"https://api.apify.com/v2/acts/{base.ACTOR}/runs"
               f"?waitForFinish=400&token={token}")
        r = subprocess.run(
            ["curl", "-sS", "--max-time", "490", "-X", "POST", url,
             "-H", "Content-Type: application/json",
             "--data-binary", json.dumps(payload)],
            capture_output=True)
        try:
            j = json.loads(r.stdout.decode("utf-8", "replace"))
        except json.JSONDecodeError:
            continue
        if "error" in j:
            msg = str(j["error"].get("message", ""))
            print(f"[w{idx}] error {district}/{kind}: {msg[:60]}", flush=True)
            # quota hit: this worker is done; its shard is still valid
            if "quota" in msg.lower() or "limit" in msg.lower():
                break
            continue
        d = j.get("data") or {}
        spent += float(d.get("usageTotalUsd") or 0)
        ds = d.get("defaultDatasetId")
        added = 0
        if ds:
            items = _dataset(token, ds)
            for p in items:
                row = base.to_row(p, kind, district)
                if not row or row["place_id"] in seen:
                    continue
                seen.add(row["place_id"])
                out.append(row)
                added += 1
        # durable per query, per shard
        tmp = shard_path(idx) + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
        os.replace(tmp, shard_path(idx))

        # Record the query as done, in its OWN file per worker.
        #
        # The parent read `apify_sweep_done.json`, but nothing ever wrote
        # it from here — so re-running after a stop re-paid for every
        # query already answered. Measured 2026-12-13: a stopped sweep
        # resumed from query 0 instead of query ~250, and the only signal
        # was the shard count going DOWN.
        #
        # Per-worker files rather than one shared file: four processes
        # appending to the same JSON would interleave and corrupt it.
        dpath = os.path.join(HERE, f"apify_sweep_done_part{idx}.json")
        prior = []
        if os.path.exists(dpath):
            try:
                prior = json.load(open(dpath, encoding="utf-8"))
            except (json.JSONDecodeError, OSError):
                prior = []
        prior.append([district, kind])
        dt = dpath + ".tmp"
        with open(dt, "w", encoding="utf-8") as f:
            json.dump(prior, f, ensure_ascii=False)
        os.replace(dt, dpath)

        print(f"[w{idx}] {n}/{len(work)} {district}·{kind} +{added} "
              f"(shard {len(out)}, ${spent:.3f})", flush=True)
        time.sleep(0.5)
    print(f"[w{idx}] DONE shard={len(out)} spent=${spent:.3f}", flush=True)


def main():
    if len(base.TOKENS) < 2:
        raise SystemExit("need at least two APIFY_TOKEN values")
    rows = base._load(base.OUT, [])
    seen = {r["place_id"] for r in rows if r.get("place_id")}
    # Both the old single file and the per-worker files, so a sweep started
    # by either driver is honoured.
    done = set(map(tuple, base._load(DONE, [])))
    for i in range(len(base.TOKENS)):
        done |= set(map(tuple, base._load(
            os.path.join(HERE, f"apify_sweep_done_part{i}.json"), [])))
    # A query already covered by a previous merge is done too — the
    # main file records district_query, so the resume does not re-ask
    # anything that produced rows last time.
    done |= {(r.get("district_query"), r.get("kind_hint")) for r in rows
             if r.get("district_query")}
    work = [p for p in base.plan() if p not in done]
    print(f"already done: {len(done)} query pairs", flush=True)

    # CONTIGUOUS slices, not interleaved: worker 0 owns the head of the
    # plan and worker N the tail, so the cities are finished in the order
    # `plan()` states. Interleaving (work[i::n]) was the earlier version
    # and it let a worker reach Karaj while other workers were still on
    # Tehran districts — which is the opposite of «اول تهران کامل شود
    # بعد کرج». The old comment claimed interleaving was safer if a token
    # dies; that is true for coverage and false for ordering, and the
    # ordering is what the operator asked for.
    n = len(base.TOKENS)
    size = (len(work) + n - 1) // n
    buckets = [work[i * size:(i + 1) * size] for i in range(n)]
    print(f"{len(work)} queries across {n} workers "
          f"({[len(b) for b in buckets]})", flush=True)

    procs = []
    for i, (tok, w) in enumerate(zip(base.TOKENS, buckets)):
        if not w:
            continue
        env = dict(os.environ,
                   PAWS_WORKER_IDX=str(i),
                   PAWS_WORKER_TOKEN=tok,
                   PAWS_WORKER_WORK=json.dumps(w, ensure_ascii=False))
        procs.append(subprocess.Popen([sys.executable, __file__], env=env))
    for p in procs:
        p.wait()

    # A worker that exits non-zero produced a partial shard (or none).
    # Reporting "merged N new places" without saying so is how the first
    # run looked successful while two of four workers had died on an
    # import-time bug.
    bad = [p.returncode for p in procs if p.returncode not in (0, None)]
    if bad:
        print(f"WARNING: {len(bad)} worker(s) exited non-zero: {bad} — "
              f"their shards are partial, the merge below is still valid",
              flush=True)

    # merge shards
    merged = {r["place_id"]: r for r in rows if r.get("place_id")}
    added = 0
    for i in range(n):
        sp = shard_path(i)
        if not os.path.exists(sp):
            continue
        for r in json.load(open(sp, encoding="utf-8")):
            pid = r.get("place_id")
            if pid and pid in merged:
                continue
            merged[pid] = r
            added += 1
    final = list(merged.values())
    base._save(base.OUT, final)
    print(f"merged {added} new places; total {len(final)}", flush=True)


if __name__ == "__main__":
    # One entry point. A worker is the same file re-invoked with its slice
    # in the environment, which keeps the slice out of argv (it is a list
    # of Persian strings and argv would mangle it on Windows).
    if os.environ.get("PAWS_WORKER_IDX"):
        worker(
            os.environ["PAWS_WORKER_TOKEN"],
            [tuple(x) for x in json.loads(os.environ["PAWS_WORKER_WORK"])],
            int(os.environ["PAWS_WORKER_IDX"]),
        )
    else:
        main()
