from types import SimpleNamespace

from app.routers.published_maps import _fallback_author, _usable_author


def test_usable_author_skips_placeholder():
    assert _usable_author("Ada Lopez") == "Ada Lopez"
    assert _usable_author("Geospatial Intelligence user") is None
    assert _usable_author("  ") is None


def test_fallback_author_prefers_display_name():
    user = SimpleNamespace(display_name="Ada Lopez", email="ada@example.com")
    assert _fallback_author(user) == "Ada Lopez"


def test_fallback_author_skips_placeholder_for_email_local():
    user = SimpleNamespace(
        display_name="Geospatial Intelligence user",
        email="ada@example.com",
    )
    assert _fallback_author(user) == "ada"


def test_the_built_in_account_name_is_not_an_author():
    assert _fallback_author(SimpleNamespace(display_name=None, email="local@example.com")) is None
