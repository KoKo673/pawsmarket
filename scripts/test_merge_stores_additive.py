# -*- coding: utf-8 -*-
"""The merge's duplicate rule missed one name order, and the map showed it.

«کلینیک دامپزشکی حیوانات» and «دامپزشکی کلینیک حیوانات» are one clinic at
17 m. The rule was "same name, or one name contains the other" — and neither
string contains the other when the words are merely reordered. So the row
went in twice and both copies appeared on the map.

29 such pairs were in production. Reading the rows (not counting them) is
what found them, which is the same lesson as the three inserts before.

Run:  PYTHONIOENCODING=utf-8 python -m pytest scripts/test_merge_stores_additive.py
"""
import importlib.util
import os

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))


@pytest.fixture(scope="module")
def sn():
    spec = importlib.util.spec_from_file_location(
        "store_names", os.path.join(HERE, "store_names.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def test_reordered_words_are_the_same_business(sn):
    """The bug, in one assertion."""
    a = "کلینیک دامپزشکی حیوانات"
    b = "دامپزشکی کلینیک حیوانات"
    assert sn.norm(a) != sn.norm(b)              # containment would miss it
    assert sn.name_key(a) == sn.name_key(b)      # the word set does not
    # and the merge must treat them as one row
    assert sn.is_twin(a, 35.821415, 50.910945, b, 35.821406, 50.910757)


def test_arabic_letters_fold_before_comparison(sn):
    assert sn.name_key("كلينيك دامپزشكي ريكو") == sn.name_key("کلینیک دامپزشکی ریکو")
    assert sn.is_twin("كلينيك دامپزشكي آويد", 35.7, 51.4,
                      "کلینیک دامپزشکی آوید", 35.7, 51.4)


@pytest.mark.parametrize("a,b", [
    ("کلینیک دامپزشکی رکس", "کلینیک دامپزشکی رویال"),
    ("آرایشگاه حیوانات پوپو", "آرایشگاه حیوانات نانا"),
    ("پانسیون گربه نکو", "پانسیون گربه شریعتی"),
])
def test_different_businesses_keep_different_keys(sn, a, b):
    """The fix must not collapse genuinely separate clinics."""
    assert sn.name_key(a) != sn.name_key(b)
    # same spot, different names, neither contains the other -> not a twin
    assert not sn.is_twin(a, 35.7, 51.4, b, 35.7, 51.4)


def test_whitespace_and_case_do_not_matter(sn):
    assert sn.name_key("  Pet   Stylist  ") == sn.name_key("pet stylist")


def test_containment_still_needs_proximity(sn):
    """A chain's two branches share a name but are far apart.

    «پانسیون گربه» in Tehran and «پانسیون گربه» in Karaj must not merge.
    """
    assert not sn.is_twin("پانسیون گربه", 35.75, 51.44,
                          "پانسیون گربه", 35.83, 50.99)


def test_same_name_at_the_same_spot_is_a_twin(sn):
    assert sn.is_twin("کلینیک دامپزشکی تریتا", 35.7, 51.4,
                      "کلینیک دامپزشکی تریتا", 35.70001, 51.40001)
