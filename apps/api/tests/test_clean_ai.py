"""Unit tests for Clean AI heuristic suggest / fuse (no OpenAI / DB)."""

from app.services.clean_ai import heuristic_fuse_strings, heuristic_normalize_string


def test_heuristic_normalize_title_cases_all_caps():
    assert heuristic_normalize_string("ACME FACILITY") == "Acme Facility"


def test_heuristic_normalize_keeps_mixed():
    assert heuristic_normalize_string("Acme Facility") == "Acme Facility"


def test_heuristic_fuse_identical():
    assert heuristic_fuse_strings("Acme Plant", "ACME PLANT") == "Acme Plant"


def test_heuristic_fuse_substring():
    assert heuristic_fuse_strings("Acme", "Acme Plant LLC") == "Acme Plant LLC"


def test_heuristic_fuse_empty_side():
    assert heuristic_fuse_strings("", "Only B") == "Only B"
    assert heuristic_fuse_strings("Only A", "") == "Only A"
