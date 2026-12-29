"""Pure Dataset AI column-fill helpers (no DB)."""

from app.services.clean_ai_columns import (
    all_property_values,
    collapse_contains_hits,
    distinct_property_values,
    match_lookup_rows,
)


def test_contains_unique_writes_name():
    hits = collapse_contains_hits(
        {"p1": [("poly-a", "PG&E")], "p2": [(None, None)]},
        miss_mode="empty",
    )
    by_id = {h["id"]: h for h in hits}
    assert by_id["p1"]["status"] == "answered"
    assert by_id["p1"]["value"] == "PG&E"
    assert by_id["p1"]["featureId"] == "poly-a"
    assert by_id["p2"]["status"] == "empty"
    assert by_id["p2"]["value"] is None


def test_contains_overlap_stays_empty():
    hits = collapse_contains_hits(
        {"p1": [("a", "PG&E"), ("b", "SCE")]},
        overlap_mode="empty",
    )
    assert hits[0]["status"] == "overlap"
    assert hits[0]["value"] is None
    assert hits[0]["overlapN"] == 2
    assert hits[0]["overlapValues"] == ["PG&E", "SCE"]


def test_contains_overlap_join_writes_both_names():
    hits = collapse_contains_hits(
        {"p1": [("a", "PG&E"), ("b", "SCE")]},
    )
    assert hits[0]["status"] == "answered"
    assert hits[0]["value"] == "PG&E, SCE"


def test_contains_overlap_smallest_picks_nested():
    hits = collapse_contains_hits(
        {"p1": [("iou", "PG&E", 1000.0), ("pou", "Roseville Electric", 10.0)]},
        overlap_mode="smallest",
    )
    assert hits[0]["status"] == "answered"
    assert hits[0]["value"] == "Roseville Electric"


def test_contains_outside_writes_label():
    hits = collapse_contains_hits(
        {"p1": [(None, None)]},
        miss_mode="label",
    )
    assert hits[0]["status"] == "answered"
    assert hits[0]["value"] == "Not Applicable"


def test_contains_same_name_two_polygons_writes_value():
    hits = collapse_contains_hits(
        {"p1": [("a", "PG&E"), ("b", "PG&E")]}
    )
    assert hits[0]["status"] == "answered"
    assert hits[0]["value"] == "PG&E"


def test_lookup_unique_case_insensitive():
    hits = match_lookup_rows(
        [("r1", "  Pg&e  "), ("r2", "missing")],
        [("PG&E", "0.22"), ("SCE", "0.18")],
    )
    by_id = {h["id"]: h for h in hits}
    assert by_id["r1"]["status"] == "answered"
    assert by_id["r1"]["value"] == "0.22"
    assert by_id["r2"]["status"] == "unmatched"
    assert by_id["r2"]["value"] is None


def test_lookup_ambiguous_key_unmatched():
    hits = match_lookup_rows(
        [("r1", "PG&E")],
        [("PG&E", "0.22"), ("pg&e", "0.30")],
    )
    assert hits[0]["status"] == "unmatched"
    assert hits[0]["value"] is None


def test_distinct_property_values_casefold_and_cap():
    values, truncated = distinct_property_values(
        [
            {"Name": "PG&E"},
            {"name": "pg&e"},
            {"Name": "SCE"},
            {"Name": ""},
            {"other": "skip"},
        ],
        "name",
        cap=200,
    )
    assert values == ["PG&E", "SCE"]
    assert truncated is False


def test_distinct_property_values_truncates():
    rows = [{"u": f"U{i}"} for i in range(5)]
    values, truncated = distinct_property_values(rows, "u", cap=3)
    assert len(values) == 3
    assert truncated is True


def test_all_property_values_keeps_duplicates():
    values, truncated = all_property_values(
        [{"Name": "PG&E"}, {"Name": "PG&E"}, {"Name": "SCE"}],
        "name",
    )
    assert values == ["PG&E", "PG&E", "SCE"]
    assert truncated is False
