"""Schema steps run on every new install, long after the app has changed."""

from pathlib import Path

VERSIONS = Path(__file__).resolve().parents[1] / "alembic" / "versions"


def test_migrations_do_not_import_the_app() -> None:
    for path in VERSIONS.glob("*.py"):
        text = path.read_text(encoding="utf-8")
        assert "from app" not in text and "import app" not in text, path.name
