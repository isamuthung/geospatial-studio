from uuid import UUID

from app.services.collab import (
    avatar_color_from_prefs,
    avatar_image_from_prefs,



    presence_color,
)


def test_presence_color_stable():
    uid = UUID("12345678-1234-1234-1234-123456789abc")
    assert presence_color(uid) == presence_color(str(uid))
    assert presence_color(uid).startswith("#")


def test_avatar_color_pref_overrides_hash():
    uid = UUID("12345678-1234-1234-1234-123456789abc")
    assert avatar_color_from_prefs({"avatarColor": "#ff8800"}, uid) == "#ff8800"
    assert avatar_color_from_prefs({"avatarColor": "nope"}, uid) == presence_color(uid)
    assert avatar_color_from_prefs({}, uid) == presence_color(uid)


def test_avatar_image_from_prefs():
    assert avatar_image_from_prefs({}) == (False, None)
    assert avatar_image_from_prefs({"avatarImage": True, "avatarImageAt": "t"}) == (
        True,
        "t",
    )


def test_linked_public_source_id():
    from app.services.collab import linked_public_source_id

    uid = UUID("12345678-1234-1234-1234-123456789abc")
    assert linked_public_source_id(None) is None
    assert linked_public_source_id({}) is None
    assert linked_public_source_id({"linkedPublicSourceId": str(uid)}) == uid
    assert linked_public_source_id({"linkedPublicSourceId": "nope"}) is None
