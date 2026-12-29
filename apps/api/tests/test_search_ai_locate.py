"""Locate / geocode helpers used by Dataset AI Column → Locate."""

from app.services.search_ai import LOCATE_CAP, is_placeholder_facility_name


def test_locate_cap():
    assert LOCATE_CAP == 80


def test_placeholder_names_skip_geocode():
    assert is_placeholder_facility_name("n/a")
    assert is_placeholder_facility_name("Unknown")
    assert is_placeholder_facility_name("--")
    assert not is_placeholder_facility_name("Hyperion Treatment Plant")
