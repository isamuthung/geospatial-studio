"""Run label helpers for plug-in result titles."""

from datetime import datetime, timezone

from app.plugins.run_label import (
    default_run_label,
    resolve_run_label,
    run_label_from_request,
    titled_output,
)


def test_default_run_label_includes_index_and_time():
    when = datetime(2026, 1, 7, 15, 5, tzinfo=timezone.utc)
    label = default_run_label(run_index=3, when=when)
    assert label.startswith("Run 3 · ")
    assert "Jan" in label or "7" in label


def test_resolve_prefers_explicit_label():
    assert resolve_run_label({"runLabel": "  Eaton A  "}, run_index=9) == "Eaton A"
    assert resolve_run_label({"runLabel": ""}, run_index=2).startswith("Run 2 · ")


def test_titled_output_prefixes_output():
    assert titled_output("Run 1 · Jan 7", "Perimeters") == "Run 1 · Jan 7 · Perimeters"
    assert titled_output("", "Arrival Time") == "Arrival Time"


def test_run_label_from_request_reads_top_or_config():
    assert run_label_from_request({"runLabel": "Top"}) == "Top"
    assert run_label_from_request({"config": {"runLabel": "Nested"}}) == "Nested"
    assert run_label_from_request({}) is None
