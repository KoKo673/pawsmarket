# -*- coding: utf-8 -*-
"""Every Tehran and Karaj neighbourhood, every service category, via Google Maps.

Why neighbourhoods and not one city query
-----------------------------------------
Maps returns about nine results per search and stops — it has no "page 2".
Measured 2026-12-14, scrolling the results rail forty rounds:

    «آرایشگاه حیوانات خانگی تهران»        -> 9, rail stopped after 4 rounds
    «آرایشگاه حیوانات خانگی سعادت آباد»    -> 18
    «grooming سعادت آباد»                 -> 16
    «آرایشگاه حیوانات خانگی سعادت آباد تهران» -> 6

Two things follow, and both are in the term list below:

  * **A neighbourhood narrows the set** («سعادت آباد» found businesses the
    city query never showed), so the sweep is per neighbourhood, not per city.
  * **A shorter term finds more.** «grooming سعادت آباد» beat «آرایشگاه
    حیوانات خانگی سعادت آباد» by 10 rows — a long query over-constrains
    Maps' own matching. So each category pairs one short word with the
    district.

The district list is the one `fetch_apify_places.py` already uses (103
entries, Tehran's 22 مناطق plus the named neighbourhoods plus Karaj), read
from that file rather than copied, so the two sweeps cannot drift apart.

Run:  PYTHONIOENCODING=utf-8 python scripts/collect_gmaps_districts.py
Writes scripts/gmaps_places.json (same shape classify_gmaps_places.py reads).
"""
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request


def log(msg):
    """Progress to stdout, flushed — the run is watched through a log file."""
    print(msg, flush=True)

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get("GMAPS_OUT") or os.path.join(HERE, "gmaps_places.json")
CDP = os.environ.get("GMAPS_CDP") or "http://127.0.0.1:9340"
# Two browsers can sweep disjoint slices at once: GMAPS_FROM / GMAPS_TO are
# 1-based inclusive; each slice ships its own file and the merge step joins them.
SLICE_FROM = int(os.environ.get("GMAPS_FROM") or 1)
SLICE_TO = int(os.environ.get("GMAPS_TO") or 0)

# One short word per category. Each proved to return more than its long form.
#
# GMAPS_KINDS narrows this for a resumed slice. By district 22 of 41 the vet
# terms were finding nothing new — 225 vet clinics were already collected and
# each district added 1-2 rows against 8 terms of work. The scarce categories
# are grooming, boarding and shelter, so a resumed slice spends its time on
# those and skips vet. Set GMAPS_KINDS=groomer,boarding,shelter.
TERMS = {
    "groomer": ["grooming", "آرایشگاه حیوانات"],
    "boarding": ["پانسیون", "پانسیون حیوانات"],
    "shelter": ["پناهگاه حیوانات", "خانه حیوانات"],
    "vet": ["دامپزشکی", "کلینیک دامپزشکی"],
}
_kinds = os.environ.get("GMAPS_KINDS")
if _kinds:
    TERMS = {k: v for k, v in TERMS.items() if k in _kinds.split(",")}
    if not TERMS:
        sys.exit(f"GMAPS_KINDS={_kinds!r} selected no known kind")


def districts():
    """The 103 districts, read from the sibling script so there is one list."""
    src = open(os.path.join(HERE, "fetch_apify_places.py"), encoding="utf-8").read()
    m = re.search(r"DISTRICTS = \[(.*?)\]", src, re.S)
    raw = re.findall(r'"([^"]+)"', m.group(1))
    seen, out = set(), []
    for d in raw:
        n = re.sub(r"\s*تهران\s*$|\s*کرج\s*$", "", d).strip()
        if n in seen or not n:
            continue
        seen.add(n)
        out.append(d)
    return out


class Browser:
    def __init__(self):
        try:
            from websocket import create_connection
        except ImportError:
            sys.exit("websocket-client is required")
        d = json.loads(urllib.request.urlopen(CDP + "/json/list", timeout=10).read())
        page = next((p for p in d if p["type"] == "page"), None)
        if not page:
            sys.exit("no page open on the debug port")
        self.ws = create_connection(page["webSocketDebuggerUrl"], timeout=120)
        self.mid = 0
        self._send("Page.enable")
        self._send("Runtime.enable")

    def _send(self, method, params=None):
        self.mid += 1
        self.ws.send(json.dumps({"id": self.mid, "method": method,
                                 "params": params or {}}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get("id") == self.mid:
                return m

    def ev(self, expr):
        r = self._send("Runtime.evaluate", {"expression": expr,
                                           "awaitPromise": True,
                                           "returnByValue": True})
        return (r.get("result") or {}).get("result", {}).get("value")

    def _scrape(self, rounds):
        """Scroll until Maps itself says the list has ended.

        The old loop stopped when the card count stopped growing. That is a
        guess: a slow network makes two rounds look the same while more
        results are still coming, and the operator watched exactly that
        happen. Maps shows «You've reached the end of the list» when the set
        is genuinely complete, and that is the only signal worth trusting.
        «Back to top» is the same marker under its other label.

        Returns the cards plus whether the end marker was seen, so the caller
        can record an incomplete result instead of silently keeping it.
        """
        return self.ev("""(async () => {
          const END = /You've reached the end of the list|Back to top|به پایان رسید/i;
          const rail = document.querySelector('div[role="feed"]');
          let ended = false;
          if (rail) {
            let last = -1, same = 0;
            for (let i = 0; i < %d; i++) {
              rail.scrollBy(0, 6000);
              await new Promise(r => setTimeout(r, 1400));
              // the end marker lives at the bottom of the rail
              if (END.test(document.body.innerText || '')) { ended = true; break; }
              const n = document.querySelectorAll('a[href*="/maps/place/"]').length;
              if (n === last) {
                if (++same >= 4) break;   // stalled four rounds; give up
              } else { same = 0; last = n; }
            }
            // one last look after the final scroll
            if (!ended && END.test(document.body.innerText || '')) ended = true;
          }
          const out = [];
          for (const a of document.querySelectorAll('a[href*="/maps/place/"]')) {
            const l = (a.getAttribute('aria-label') || '').trim();
            if (!l) continue;
            const c = a.href.match(/!3d(-?\\d+\\.\\d+)!4d(-?\\d+\\.\\d+)/);
            const p = a.href.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
            out.push({name: l, lat: c ? +c[1] : null, lng: c ? +c[2] : null,
                      pid: p ? p[1] : null});
          }
          return {cards: out, ended: ended};
        })()""" % rounds) or {"cards": [], "ended": False}

    def _ready(self):
        """True when Maps has finished loading: either a result rail with
        cards in it, or Maps' own "no results" text.

        A spinner is neither. The operator watched a browser sit on the
        spinner for minutes, reloaded by hand, and the full result set
        appeared — so "no rail yet" and "no results" must not look the same
        to the collector. It did, and every district that stalled was
        recorded as empty.
        """
        return self.ev("""(() => {
          const cards = document.querySelectorAll('a[href*="/maps/place/"]');
          if (cards.length > 0) return true;
          const t = document.body ? document.body.innerText : '';
          // A short result set can show the end marker before any scroll.
          if (/You've reached the end of the list|Back to top/i.test(t))
            return true;
          return /No results found|نتیجه‌ای یافت نشد|نتایجی یافت نشد/.test(t);
        })()""") is True

    def cards(self, query, wait=4.5, rounds=8):
        """One search, retried — with a reload — until Maps actually answers.

        The spin-and-hope path this replaces: navigate, sleep 4.5s, scrape.
        When Maps was slower than 4.5s the scrape found no rail, returned
        [], and the district was written off as having no businesses. That
        is a silent false negative, and it is what made the sweep look
        saturated when it was not.
        """
        url = ("https://www.google.com/maps/search/" +
               urllib.parse.quote(query))
        self._send("Page.navigate", {"url": url})
        time.sleep(wait)
        for attempt in range(1, 5):
            if self._ready():
                return self._scrape(rounds)
            # Still spinning. Alternating a cache-busting reload with a
            # fresh navigate clears it more reliably than either alone: a
            # reload reuses Maps' mounted app, a navigate rebuilds it. The
            # operator cleared a stalled page by hand, and that is a full
            # reload — not a longer wait on the same spinner.
            log(f"  stall (attempt {attempt}): {query[:50]}")
            if attempt % 2:
                self._send("Page.reload", {"ignoreCache": True})
            else:
                self._send("Page.navigate", {"url": url})
            time.sleep(wait + attempt)
        # Four attempts and still nothing: scrape once more so a slow page
        # that finally painted is not thrown away, and let the caller see
        # whatever is there.
        log(f"  still not ready after 4 attempts: {query[:50]}")
        return self._scrape(rounds)


def main():
    ds_all = districts()
    ds = ds_all[SLICE_FROM - 1:SLICE_TO or None]
    print(f"{len(ds)}/{len(ds_all)} districts × "
          f"{sum(len(v) for v in TERMS.values())} terms "
          f"= {len(ds) * sum(len(v) for v in TERMS.values())} searches",
          flush=True)
    b = Browser()

    rows, seen = [], set()
    incomplete = []     # queries whose scroll never reached Maps' end marker
    # resume: a previous run may have covered part of the sweep
    if os.path.exists(OUT):
        try:
            rows = json.load(open(OUT, encoding="utf-8"))
            seen = {r["place_id"] for r in rows}
            print(f"resuming with {len(rows)} rows already collected", flush=True)
        except (json.JSONDecodeError, OSError):
            rows = []

    for i, dist in enumerate(ds, 1):
        added_here = 0
        for kind, terms in TERMS.items():
            for term in terms:
                q = f"{term} {dist}"
                try:
                    got = b.cards(q)
                except Exception as e:  # noqa: BLE001
                    print(f"  {dist}: {type(e).__name__}", flush=True)
                    continue
                cards = got.get("cards") or []
                if not got.get("ended"):
                    # The scroll never saw Maps' end marker, so this result
                    # may be missing businesses. Recorded rather than
                    # discarded — but a district whose every term is
                    # incomplete is reported at the end of the run.
                    incomplete.append(q)
                for c in cards:
                    if not c.get("lat") or not c.get("pid"):
                        continue
                    pid = "gmaps:" + c["pid"]
                    if pid in seen:
                        continue
                    seen.add(pid)
                    rows.append({"name": c["name"], "lat": c["lat"],
                                 "lng": c["lng"], "kind": kind,
                                 "city": "کرج" if "کرج" in dist else "تهران",
                                 "district": dist, "place_id": pid})
                    added_here += 1
                time.sleep(0.7)
        # durable after every district
        tmp = OUT + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(rows, f, ensure_ascii=False, indent=1)
        os.replace(tmp, OUT)
        print(f"[{i}/{len(ds)}] {dist:24} +{added_here:3} (total {len(rows)})",
              flush=True)

    from collections import Counter
    print(f"\nwrote {OUT}: {len(rows)} rows")
    print("  kinds:", dict(Counter(r["kind"] for r in rows)))
    print("  cities:", dict(Counter(r["city"] for r in rows)))
    if incomplete:
        # Named so the next run can redo exactly these, instead of the whole
        # sweep. "No end marker seen" is not proof of a complete result.
        print(f"  {len(incomplete)} search(es) ended WITHOUT the end marker:")
        for q in incomplete[:20]:
            print("   ", q)
        json.dump(incomplete, open(OUT + ".incomplete.json", "w",
                                   encoding="utf-8"),
                  ensure_ascii=False, indent=1)
        print(f"  wrote {OUT}.incomplete.json")


if __name__ == "__main__":
    main()
