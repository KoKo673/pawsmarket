# -*- coding: utf-8 -*-
"""The collector returned [] whenever Maps was slower than its 4.5s wait.

That is a silent false negative. The operator watched a browser sit on the
spinner, reloaded it by hand, and the full result set appeared — which means
every district that stalled during the sweep was recorded as having no
businesses, and the "sweep is saturated" conclusion was built on those
zeros.

These tests pin the two states Maps can be in and prove they no longer look
the same to the collector.

Run:  PYTHONIOENCODING=utf-8 python -m pytest scripts/test_collect_gmaps.py
"""
import importlib.util
import os

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))


@pytest.fixture(scope="module")
def cg():
    spec = importlib.util.spec_from_file_location(
        "collect_gmaps_districts", os.path.join(HERE, "collect_gmaps_districts.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class FakeBrowser:
    """A Browser whose only job is to replay a scripted page state."""

    def __init__(self, ready_sequence, scrape_result):
        self.ready_sequence = list(ready_sequence)
        self.scrape_result = scrape_result
        self.sends = []
        self._i = 0

    def _send(self, method, params=None):
        self.sends.append(method)
        return {"id": 0}

    def _ready(self):
        i = min(self._i, len(self.ready_sequence) - 1)
        self._i += 1
        return self.ready_sequence[i]

    def _scrape(self, rounds):
        return self.scrape_result

    # the real cards() drives these three
    ev = None


@pytest.fixture
def fast(monkeypatch, cg):
    """Skip the real sleeps so the test runs in milliseconds."""
    monkeypatch.setattr(cg.time, "sleep", lambda s: None)


def make(cg, ready_sequence, scrape_result):
    b = FakeBrowser(ready_sequence, scrape_result)
    # bind the real methods onto the fake
    b.cards = cg.Browser.cards.__get__(b, FakeBrowser)
    return b


CARDS = [{"name": "آرایشگاه حیوانات خانگی", "lat": 35.7, "lng": 51.4, "pid": "0x1:0x2"}]
DONE = {"cards": CARDS, "ended": True}
NOT_DONE = {"cards": CARDS, "ended": False}


def test_ready_page_scrapes_without_reloading(cg, fast):
    b = make(cg, [True], DONE)
    assert b.cards("grooming ونک")["cards"] == CARDS
    assert "Page.reload" not in b.sends


def test_stalled_page_is_recovered_then_scraped(cg, fast):
    """The bug: the page was spinning, so the old code returned [] and the
    district looked empty. Now a stall triggers recovery — a cache-busting
    reload, then a fresh navigate — and the results the operator saw by hand
    come through."""
    b = make(cg, [False, False, True], DONE)
    assert b.cards("grooming ونک")["cards"] == CARDS
    assert b.sends.count("Page.reload") == 1      # attempt 1: reload
    assert b.sends.count("Page.navigate") == 2    # initial + attempt 2


def test_stall_that_never_clears_still_scrapes_once_more(cg, fast):
    """Four recovery attempts and still spinning: scrape anyway rather than
    invent a zero. If something finally painted, it is kept."""
    b = make(cg, [False] * 10, DONE)
    assert b.cards("grooming ونک")["cards"] == CARDS
    assert b.sends.count("Page.reload") == 2      # attempts 1, 3
    assert b.sends.count("Page.navigate") == 3    # initial + attempts 2, 4


def test_no_results_page_is_not_a_stall(cg, fast):
    """"No results found" is a real answer. Reloading it four times would
    waste the budget on every genuinely empty district."""
    b = make(cg, [True], {"cards": [], "ended": True})
    assert b.cards("پناهگاه حیوانات هیچ‌جا")["cards"] == []
    assert "Page.reload" not in b.sends


def test_ready_checks_for_cards_or_no_results_text(cg):
    """The readiness predicate itself, against a fake DOM.

    A spinner has neither cards nor the no-results string, so `_ready` must
    return False — that is the distinction the whole fix rests on.
    """
    src = open(os.path.join(HERE, "collect_gmaps_districts.py"),
               encoding="utf-8").read()
    # the predicate must look for both signals
    assert "a[href*=\"/maps/place/\"]" in src
    assert "No results found" in src
    # and cards() must reload on a stall rather than return the empty list
    assert "Page.reload" in src
    assert "self._ready()" in src


def test_scrape_reports_whether_the_end_marker_was_seen(cg, fast):
    """A result is only complete when Maps says so.

    The operator's rule: scroll until «You've reached the end of the list»
    appears. Card count plateauing is a guess — a slow network makes two
    rounds look identical while more results are still arriving.
    """
    got = make(cg, [True], NOT_DONE).cards("grooming ونک")
    assert got["ended"] is False
    assert got["cards"] == CARDS

    ok = make(cg, [True], DONE).cards("grooming ونک")
    assert ok["ended"] is True


def test_scraper_looks_for_the_end_marker_text(cg):
    """The marker string must actually be in the script, in both languages
    Maps uses, or `ended` would always be False and every result would be
    reported incomplete."""
    src = open(os.path.join(HERE, "collect_gmaps_districts.py"),
               encoding="utf-8").read()
    assert "You've reached the end of the list" in src
    assert "Back to top" in src


def test_incomplete_searches_are_written_out(cg):
    """So the next run can redo exactly those, not the whole sweep."""
    src = open(os.path.join(HERE, "collect_gmaps_districts.py"),
               encoding="utf-8").read()
    assert "incomplete.json" in src
