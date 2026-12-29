"""Run ids and request paths stay portable, including on Windows."""

from pathlib import Path

import pytest

from app.plugins.paths import request_relpath, run_directory, validate_run_id
from app.routers.plugins import catalog_item


def test_run_id_accepts_the_platform_form():
    assert validate_run_id("run_8f3c2a1b9c") == "run_8f3c2a1b9c"


@pytest.mark.parametrize(
    "run_id",
    ["", "run 1", "run/1", "a" * 65, r"run_abc\inputs", "C:\\run"],
)
def test_run_id_rejects_unsafe_values(run_id: str):
    with pytest.raises(ValueError):
        validate_run_id(run_id)


def test_request_path_uses_forward_slashes():
    assert (
        request_relpath("run_8f3c2a", "inputs", "parcels", "0.gpkg")
        == "run_8f3c2a/inputs/parcels/0.gpkg"
    )


@pytest.mark.parametrize(
    "parts",
    [
        (r"run_abc\inputs",),
        ("C:/jobs/run_abc",),
        ("/etc/passwd",),
        ("..", "secret"),
        ("run_abc", "..", "secret"),
    ],
)
def test_request_path_rejects_escapes(parts: tuple[str, ...]):
    with pytest.raises(ValueError):
        request_relpath(*parts)


def test_run_directory_stays_under_the_jobs_root(tmp_path: Path):
    path = run_directory(tmp_path, "run_abc")
    assert path == (tmp_path / "run_abc").resolve()
    assert tmp_path.resolve() in path.parents


def test_catalog_item_has_no_secret():
    plugin = type(
        "Row",
        (),
        {
            "id": "6f1c0b2e-7a41-4c0e-9b3a-0c5e8f2a1d10",
            "slug": "example",
            "name": "Example",
            "description": "A plug-in",
            "default_base_url": "http://localhost:8100",
            "added_by": None,
            "archived_at": None,
        },
    )()
    item = catalog_item(plugin)
    assert item["status"] == "not_connected"
    assert "secret" not in item
    assert item["defaultBaseUrl"] == "http://localhost:8100"
    assert item["removable"] is False
    assert item["archived"] is False


def test_plugin_code_does_not_name_the_stub():
    """The stub name lives in the migration seed, not in platform code paths."""
    api = Path(__file__).resolve().parents[1]
    repo = api.parents[1]
    files = [
        *sorted((api / "app" / "plugins").glob("*.py")),
        api / "app" / "routers" / "plugins.py",
        api / "app" / "routers" / "plugin_project.py",
        *sorted((repo / "apps" / "web" / "src" / "components" / "workspace" / "plugins").glob("*.tsx")),
        repo / "apps" / "web" / "src" / "components" / "home" / "PluginsHome.tsx",
        *sorted((repo / "apps" / "web" / "src" / "lib").glob("plugin*.ts")),
    ]
    for path in files:
        text = path.read_text(encoding="utf-8").lower()
        assert "wildfire" not in text, path


# Names that belong to one product plug-in. Generic words stay allowed:
# parcels, buildings, tree_canopy, land_cover, mode, units, bldg_, canopy_, _pctile.
_PLUGIN_SPECIFIC = (
    "wildfire",
    "parcel_profile",
    "hex_summary",
    "cluster_summary",
    "cluster_distance_m",
)
_SCAN_SUFFIXES = {".py", ".ts", ".tsx", ".js", ".jsx"}


def _platform_sources() -> list[Path]:
    """Application code only. Tests, migrations, fixtures, and docs are out of scope."""
    api = Path(__file__).resolve().parents[1]
    repo = api.parents[1]
    roots = [api / "app", repo / "apps" / "web" / "src"]
    found: list[Path] = []
    for root in roots:
        if not root.is_dir():
            continue
        for path in root.rglob("*"):
            if not path.is_file() or path.suffix.lower() not in _SCAN_SUFFIXES:
                continue
            name = path.name.lower()
            if ".test." in name or name.endswith("_test.py"):
                continue
            if any(part in {"__pycache__", "node_modules", ".next"} for part in path.parts):
                continue
            found.append(path)
    return found


def test_platform_code_has_no_plugin_product_identifiers():
    """A product plug-in's names stay in its own repo, the seed, and tests."""
    hits: list[str] = []
    for path in _platform_sources():
        try:
            lines = path.read_text(encoding="utf-8").splitlines()
        except UnicodeError:
            continue
        for number, line in enumerate(lines, start=1):
            folded = line.lower()
            for token in _PLUGIN_SPECIFIC:
                if token not in folded:
                    continue
                # CAL FIRE's catalog blurb uses the word in ordinary English.
                # It is not the parcel plug-in's id, slot, or column.
                if token == "wildfire" and "transmission hardening" in folded:
                    continue
                hits.append(f"{path}:{number}: {token}")
    assert hits == [], "plug-in-specific identifiers in platform code:\n" + "\n".join(hits)
