# -*- coding: utf-8 -*-
"""Every name below has been misclassified at least once in this project.

The insert is what a visitor sees. Three times a category was taken from the
search term instead of the name, and three times 50-65 wrong rows reached the
live database before anyone noticed. These tests exist so the fourth cannot
happen: each case is a real name that a real Google Maps query returned.

Run:  PYTHONIOENCODING=utf-8 python -m pytest scripts/test_classify_gmaps_places.py
"""
import importlib.util
import os

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))


@pytest.fixture(scope="module")
def cg():
    spec = importlib.util.spec_from_file_location(
        "classify_gmaps_places", os.path.join(HERE, "classify_gmaps_places.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def cat(cg, name):
    return cg.category_of({"name": name})


# --- the four categories, correctly named -----------------------------------

@pytest.mark.parametrize("name", [
    "آرایشگاه حیوانات خانگی پتیوا",
    "ارایشگاه حیوانات نور چشمی",            # «ارایش» without the second alef
    "Jam pet grooming",
    "گورمینگ آرایشگاه سگ وگربه لوسی",        # «گورمینگ» misspelling
    "سالن آرایش حیوانات رسول فرجی",
])
def test_groomer(cg, name):
    assert cat(cg, name) == "groomer"


@pytest.mark.parametrize("name", [
    "پانسیون گربه شریعتی",
    "پانسیون حیوانات کلبه سبز",
    "هتل حیوانات خانگی پرشین",
    "هتل پانسیون پت هاب",
    "پانسیون مسیرسبز(سگ و گربه و خرگوش)",
])
def test_boarding(cg, name):
    assert cat(cg, name) == "boarding"


@pytest.mark.parametrize("name", [
    "Vafa Animal Shelter",
    "Hatam Animals shelter پناهگاه حیوانات حاتم",
    "پرورشگاه سگ",
    "کلبه حیوانات دروس",       # «کلبه حیوانات» is how Tehran shelters name themselves
    "کلبه حیوانات شهرری",
    "کلبه حیوانات فرمانیه",
    "کلبه حیوانات سمرقند",
])
def test_shelter(cg, name):
    assert cat(cg, name) == "shelter"


@pytest.mark.parametrize("name", [
    "کلینیک دامپزشکی شاهو",
    "كلينيك دامپزشكي آويد",                  # Arabic kaf and yeh
    "کلینیک تخصصی پرندگان مرکزی",            # plural «پرندگان» has no ه
    "Behin veterinary",                      # «veterinary» is not «vet\b»
    "Small Animal Hospital (FVM-UT)",
    "کلینیک دامپزشکی دانشگاه تهران",          # the university's vet hospital
    "کلینیک دامپزشکی و پت شاپ فراپت",        # a clinic that also sells food
])
def test_vet(cg, name):
    assert cat(cg, name) == "vet"


# --- names that look like a category but are not ----------------------------

@pytest.mark.parametrize("name", [
    # boarding look-alikes: cram schools, student hostels
    "پانسیون مطالعاتی سامان",
    "پانسیون دخترانه",
    "خوابگاه دخترانه جاوجم",
    "Shamsipour's Technical College Dormitory",
    # groomer look-alikes: human barbers
    "Diplomat Hair Salon",
    "پیرایش مهدی",
    "سالن ارایشگاه مردانه",
    "Zeus barber shop&perfume",
    # shelter look-alikes: zoos, bird markets, livestock
    "Pardisan Zoo",
    "Mellat Park Wild Life",
    "Tehran Birds Market",
    "پرنده سرای نوید.",
    "گلدین فنچ تهران",
    # vet look-alikes: pharmacies, government offices, human clinics
    "Tehran Veterinary Pharmacy",
    "داروخانه دامپزشکی دکتر سیف",
    "اداره دامپزشکی شهر تهران",
    "کلینیک وفا",
    # not a business at all
    "District 8",
    "District 9",
    "Karaj",
    "تهران",
    # shops and publications
    "پت شاپ احسان",
    "پتشاپ و آرایشگاه کندی",                  # one-word «پتشاپ»
    "مجله دنیای حیوانات",
    # a business saying it is NOT a shelter
    "پت اسکایلوس خشایار هداوندی فرد (پناهگاه نیستیم)",
])
def test_not_a_service(cg, name):
    assert cat(cg, name) is None


def test_uninformative_name_is_not_guessed_from_the_search_term(cg):
    """The whole bug, in one assertion.

    «لندینگ پت» came back from a «پانسیون حیوانات» search. The name says
    nothing about boarding, so the row must be dropped — not filed under the
    term that found it. 95% of an early batch was filed this way.
    """
    for name in ["لندینگ پت", "Mishapet", "PetRide", "Loyal Dogs", "M.R.T"]:
        assert cg.category_of({"name": name, "kind": "boarding"}) is None


def test_name_beats_kind(cg):
    """When the name and the search term disagree, the name wins."""
    assert cg.category_of({"name": "آرایشگاه حیوانات پوپو",
                           "kind": "boarding"}) == "groomer"
    assert cg.category_of({"name": "پانسیون گربه نکو",
                           "kind": "groomer"}) == "boarding"


@pytest.mark.parametrize("district,city", [
    ("منطقه 5 تهران", "تهران"),
    ("سعادت‌آباد تهران", "تهران"),
    ("صادقیه", "تهران"),                 # unlabelled, still Tehran
    ("کرج عظیمیه", "کرج"),
    ("محمدشهر کرج", "کرج"),
    ("کمال‌شهر", "کرج"),                 # Karaj satellite, no «کرج» in the name
    ("ماهدشت", "کرج"),
])
def test_city_of_known_districts(cg, district, city):
    assert cg.city_of(district) == city


@pytest.mark.parametrize("district", [
    "قزوین",          # a different province
    "اسلامشهر", "ورامین", "شهر قدس", "شهریار تهران", "پردیس تهران", "نظرآباد",
])
def test_city_of_out_of_scope_is_none(cg, district):
    """The user asked for تهران و کرج, not the whole province.

    These arrived unlabelled in the district list and the collector stamped
    every unlabelled row «تهران», which would have put Qazvin businesses on
    a Tehran map.
    """
    assert cg.city_of(district) is None
    # and the row itself is dropped even when the name is a perfect match
    assert cg.category_of({"name": "آرایشگاه حیوانات خانگی پتیوا",
                           "district": district}) is None


@pytest.mark.parametrize("lat,lng,city", [
    (35.7233062, 51.4000306, "تهران"),    # Saadat Abad
    (35.5699000, 51.1700000, "تهران"),    # south Tehran
    (35.8300000, 50.9900000, "کرج"),      # Karaj centre
    (35.8700000, 50.9500000, "کرج"),      # Karaj, Gohardasht
])
def test_city_of_by_coordinates(cg, lat, lng, city):
    assert cg.city_of("هرچه", lat, lng) == city


@pytest.mark.parametrize("lat,lng,note", [
    (25.0760224, 55.2274880, "Dubai — returned for a Tehranpārs grooming query"),
    (32.6299228, 51.6932040, "Isfahan — returned for a Karaj vet query"),
    (33.8949849, 48.7406907, "Boroujerd"),
    (37.9036426, 55.9514097, "the Turkish border"),
    (31.9040915, 54.3701431, "Yazd"),
])
def test_city_of_rejects_coordinates_elsewhere_in_iran(cg, lat, lng, note):
    """The decisive gate: Google answers a district query with places from
    all over the country. The search term said Tehran; the coordinate says
    otherwise, and the coordinate wins. 145 of 1372 swept rows were here.
    """
    assert cg.city_of("منطقه 5 تهران", lat, lng) is None
    # and the row itself never reaches a category
    assert cg.category_of({"name": "کلینیک دامپزشکی شاهو", "district": "منطقه 5 تهران",
                           "lat": lat, "lng": lng}) is None


def test_city_of_karaj_satellite_town_outside_the_box(cg):
    """کمالشهر and ماهدشت sit just outside the Karaj box but are Karaj."""
    assert cg.city_of("کمال‌شهر", 35.70, 50.85) == "کرج"
    assert cg.city_of("ماهدشت", 35.7173, 50.7697) == "کرج"


def test_satellite_exemption_does_not_cover_the_whole_karaj_list(cg):
    """The exemption is for the towns, not for every district Google labels «کرج».

    «پانسیون سگ» came back tagged «کرج شاندیز» but sits at 35.93 N, 50.62 E
    — 35 km west of Karaj, outside its city. Trusting the district name alone
    kept it; trusting the coordinate drops it.
    """
    assert cg.city_of("کرج شاندیز", 35.9301, 50.6200) is None
    assert cg.category_of({"name": "پانسیون سگ", "district": "کرج شاندیز",
                           "lat": 35.9301, "lng": 50.6200}) is None


def test_faculty_is_not_a_clinic_but_a_teaching_hospital_is(cg):
    """A pet owner can walk into a hospital; a faculty is an office.

    «Faculty of Veterinary Medicine, University Of Tehran» is a department.
    «بیمارستان آموزشی … دامپزشکی دانشگاه آزاد» is the teaching hospital of
    the same kind of school and IS open to the public. The name has to say
    hospital or clinic for the academic row to survive.
    """
    assert cat(cg, "Faculty of Veterinary Medicine, University Of Tehran (FVM-UT)") is None
    assert cat(cg, "Faculty of Veterinary Medicine of Karaj Azad University") is None
    assert cat(cg, "بیمارستان آموزشی و پژوهشی و خدمات درمانی دامپزشکی "
                   "دام های کوچک دانشگاه آزاد اسلامی واحد کرج") == "vet"
    assert cat(cg, "کلینیک دامپزشکی دانشگاه تهران") == "vet"


def test_place_names_are_dropped_not_classified(cg):
    """«District 8» and «Karaj» are Maps UI text, not businesses.

    Mutation-testing this file found the two guards that used to sit here
    changed zero rows — no category rule can fire on either name — so they
    were deleted rather than kept as decoration. This test states the
    behaviour directly, so removing the *effect* cannot go unnoticed.
    """
    for name in ["District 8", "District 9", "District", "Karaj",
                 "Tehran", "کرج", "تهران", ""]:
        assert cat(cg, name) is None


def test_pharmacy_and_government_outrank_explicit_vet(cg):
    """Three guards meet in «اداره دامپزشکی» and «داروخانه دامپزشکی»; the
    order between them is what makes the result right.

    EXPLICIT_VET runs first, so PHARMACY has to be checked inside it —
    «Rooz Veterinary Pharmacy» is a medicine counter, not a clinic.
    GOVERNMENT runs before EXPLICIT_VET, so the provincial veterinary
    authority («سازمان نظام دامپزشکی») is dropped despite the word.
    """
    assert cat(cg, "Rooz Veterinary Pharmacy") is None
    assert cat(cg, "داروخانه دامپزشکی دکتر سیف") is None
    assert cat(cg, "سازمان نظام دامپزشکی استان تهران") is None
    assert cat(cg, "اداره دامپزشکی شهر ری") is None
    # the same body, in English — the Persian guard missed this one
    assert cat(cg, "Iran Veterinary Organization") is None
    # ...but a clinic that merely also sells food stays a clinic
    assert cat(cg, "کلینیک دامپزشکی و پت شاپ کایا") == "vet"


def test_explicit_groom_words_count_as_animal_context(cg):
    """«Parham Groomer» and «Dapper whiskers pets grooming» have no Persian
    animal word and no «pet» adjacency, but grooming is a trade no human
    barber names itself after."""
    assert cat(cg, "Parham Groomer پرهام گرومر") == "groomer"
    assert cat(cg, "Dapper whiskers pets grooming") == "groomer"
    # and the human barbershop that DOES contain «grooming» is still dropped
    assert cat(cg, "Raya grooming barbershop") is None


def test_load_dedupes_by_place_id(cg, tmp_path):
    """Two sweep slices can both find the same business."""
    import json
    a = tmp_path / "a.json"
    b = tmp_path / "b.json"
    row = {"name": "آرایشگاه حیوانات", "lat": 35.7, "lng": 51.4,
           "kind": "groomer", "city": "تهران", "district": "الف",
           "place_id": "gmaps:0x1:0x2"}
    b_row = {**row, "district": "ب"}
    a.write_text(json.dumps([row], ensure_ascii=False), encoding="utf-8")
    b.write_text(json.dumps([b_row], ensure_ascii=False), encoding="utf-8")
    rows = cg.load([str(a), str(b)])
    assert len(rows) == 1
    assert rows[0]["district"] == "الف"      # first occurrence wins


def test_trade_body_is_not_a_clinic(cg):
    """«نظام دامپزشکی» is the council that licenses vets, not a place to
    bring a cat. It reached the map because GOVERNMENT matched «سازمان» but
    not «نظام» — and the English name says it plainly: Tehran Veterinary
    Council."""
    assert cat(cg, "نظام دامپزشکی استان تهران ،") is None
    assert cat(cg, "Tehran Veterinary Council") is None
    assert cat(cg, "شورای نظام دامپزشکی") is None
    assert cat(cg, "انجمن دامپزشکان ایران") is None


def test_bare_category_name_is_not_a_business(cg):
    """«دامپزشکی سیار» on the map was a listing with a shop badge, ۰ vote,
    no phone and the address «منطقه ۱۱» — nothing to click through to. The
    named version is a real service and is kept."""
    assert cat(cg, "دامپزشکی سیار") is None
    assert cat(cg, "دامپزشکی") is None
    assert cat(cg, "کلینیک دامپزشکی") is None
    assert cat(cg, "دامپزشک") is None
    # …but a provider name makes it real
    assert cat(cg, "دامپزشکی سیار دکتر رضایی") == "vet"
    assert cat(cg, "دامپزشکی سیار هوم پت") == "vet"


def test_bare_name_rule_does_not_touch_the_other_categories(cg):
    """«آرایشگاه حیوانات خانگی» is unhelpful but real and already shipped;
    the rule that removed the bare vet names must not remove it."""
    assert cat(cg, "آرایشگاه حیوانات خانگی") == "groomer"
    assert cat(cg, "پانسیون گربه") == "boarding"
    assert cat(cg, "پناهگاه حیوانات") == "shelter"
