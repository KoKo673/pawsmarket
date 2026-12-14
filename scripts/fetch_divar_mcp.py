# -*- coding: utf-8 -*-
"""Collect Tehran/Karaj pet-service businesses from Divar through its MCP.

The path that led here, and why each earlier one failed:
  * OSM has 5 pet groomers mapped in all of Iran — the source is empty, not
    the query.
  * Apify/Google found 37 and its $20 of credit is spent.
  * Neshan's Search API needs an NDA that forbids storing the rows or
    showing them publicly — precisely what a public map does (ticket 19484).

Divar is where Iranian service businesses actually advertise. Its own MCP
(mm dju's divar-mcp, public and keyless) returns structured cards, and
`ad_details` adds the coordinates from the ad's own map section. Phone
numbers are never included — Divar keeps those behind a login — so a row
here has name, district, coordinates and the ad URL, and no phone. A shop
with a precise pin is useful on a map; a shop with neither is not.

The MCP rejects requests through a proxy (403 from Cloudflare), so this
talks to it directly.

Run:  PYTHONIOENCODING=utf-8 python scripts/fetch_divar_mcp.py
Writes scripts/divar_places.json in the shape clean_apify_places.py reads.
"""
import json
import os
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "divar_places.json")
MCP = "https://divar-mcp.mmdju2.workers.dev/mcp"

# One query per category. Divar's search is loose, so several phrasings per
# kind — «آرایشگاه حیوانات» alone misses the salons that call themselves
# «گرومر» or advertise only the service.
TERMS = {
    "groomer": ["آرایشگاه حیوانات", "آرایشگر حیوانات خانگی", "گرومینگ سگ",
                "اصلاح سگ گربه", "پت استایل"],
    "boarding": ["پانسیون حیوانات", "پانسیون سگ", "هتل حیوانات",
                 "نگهداری حیوانات"],
    "shelter": ["پناهگاه حیوانات", "خانه حیوانات", "پرورشگاه حیوانات"],
    "vet": ["کلینیک دامپزشکی", "دامپزشکی"],
}

# Divar city ids: 1 = Tehran, 2 = Karaj (from divar://cities).
CITIES = {"1": "تهران", "2": "کرج"}

# A listing that is an advertisement *about* a business rather than one:
# job posts, product sales, and the site's own "boosted" marker leaking in.
NOT_A_BUSINESS = ("استخدام", "نیاز به", "همکاری", "خرید ", "واگذاری",
                  "برای فروش")


def _rpc(name, args, timeout=90, tries=4):
    """One tool call, retried on the rate limit the MCP applies.

    Measured 2026-12-14: a full sweep got 23 results for the first query and
    then HTTP errors for every one after it. The same call answered fine a
    minute later, so it is a burst limit, not a block — retrying with a
    growing wait is enough, and it costs nothing but time.
    """
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                       "params": {"name": name, "arguments": args}}).encode()
    last = None
    for attempt in range(tries):
        req = urllib.request.Request(MCP, data=body, headers={
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "User-Agent": "pawsmarket-catalogue/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read().decode("utf-8", "replace")
            break
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(3 * (attempt + 1))
    else:
        raise last
    # Streamable HTTP answers either bare JSON or an SSE frame.
    if raw.lstrip().startswith("event:") or raw.lstrip().startswith("data:"):
        for line in raw.splitlines():
            if line.startswith("data:"):
                raw = line[5:].strip()
                break
    d = json.loads(raw)
    content = (d.get("result") or {}).get("content") or []
    txt = "".join(c.get("text", "") for c in content if c.get("type") == "text")
    if not txt:
        raise ValueError("empty tool result")
    return json.loads(txt)


def search(term, city_id, limit=40):
    d = _rpc("search_ads", {"query": term, "city": CITIES[city_id],
                            "limit": limit})
    return d.get("items") or []


def details(token):
    try:
        d = _rpc("ad_details", {"token": token})
    except Exception:  # noqa: BLE001
        return None
    # The tool wraps the ad; coordinates live under map/details.
    return d


def _coords(d):
    """Pull lat/lng from ad_details — the key is `lon`, not `lng`.

    Measured 2026-12-14: `ad_details` returns
    `location: {"lat": 35.8021, "lon": 51.4369}`. The first version of this
    looked for `lng`/`longitude` only, found neither, and every row came
    back without a pin — which would have made the whole collection useless
    on a map while looking like a successful run.
    """
    if not isinstance(d, dict):
        return None, None
    stack = [d]
    while stack:
        o = stack.pop()
        if isinstance(o, dict):
            lat = o.get("latitude", o.get("lat"))
            lng = o.get("longitude", o.get("lng", o.get("lon")))
            if lat is not None and lng is not None:
                try:
                    return float(lat), float(lng)
                except (TypeError, ValueError):
                    pass
            stack.extend(v for v in o.values() if isinstance(v, (dict, list)))
        elif isinstance(o, list):
            stack.extend(v for v in o if isinstance(v, (dict, list)))
    return None, None


def main():
    rows, seen = [], set()
    for city_id, city_name in CITIES.items():
        for kind, terms in TERMS.items():
            for term in terms:
                try:
                    items = search(term, city_id)
                except Exception as e:  # noqa: BLE001
                    print(f"  {city_name} {term}: {type(e).__name__}", flush=True)
                    continue
                added = 0
                for it in items:
                    tok = it.get("token")
                    title = (it.get("title") or "").strip()
                    if not tok or tok in seen or not title:
                        continue
                    if any(b in title for b in NOT_A_BUSINESS):
                        continue
                    seen.add(tok)
                    det = details(tok)
                    lat, lng = _coords(det) if det else (None, None)
                    if lat is None:
                        # A card without a pin is still a real business; keep
                        # it so the row exists, and let the merge skip it.
                        lat = lng = None
                    rows.append({
                        "name": title,
                        "kind_hint": kind,
                        "district_query": it.get("district") or city_name,
                        "category": None,
                        "categories": [],
                        "address": f"{city_name}، {it.get('district') or ''}".strip(" ،"),
                        "neighborhood": it.get("district"),
                        "phone": None,
                        "website": it.get("url"),
                        "lat": lat,
                        "lng": lng,
                        "rating": None,
                        "reviews": None,
                        "place_id": f"divar:{tok}",
                    })
                    added += 1
                    time.sleep(1.2)
                print(f"  {city_name:6} {kind:9} {term:22} +{added} "
                      f"(total {len(rows)})", flush=True)
                time.sleep(1.5)

    kept = [r for r in rows if r["lat"] is not None]
    tmp = OUT + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=1)
    os.replace(tmp, OUT)
    from collections import Counter
    print(f"\nwrote {OUT}: {len(rows)} rows, {len(kept)} with coordinates")
    print("  by kind:", dict(Counter(r["kind_hint"] for r in rows)))


if __name__ == "__main__":
    main()
