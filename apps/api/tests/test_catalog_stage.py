from uuid import UUID

from fastapi import HTTPException

from app.services.catalog_stage import decide_catalog_stage_target


UID = UUID("00000000-0000-0000-0000-000000000001")
GROUP = UUID("00000000-0000-0000-0000-00000000000a")
OTHER = UUID("00000000-0000-0000-0000-00000000000b")


def test_public_published_stages_self():
    assert (
        decide_catalog_stage_target(
            visibility="public",
            status="published",
            created_by=None,
            user_id=UID,
            source_group_id=None,
            collab_group_id=None,
            linked_public_id=None,
        )
        == "self"
    )


def test_public_foldered_draft_stages_self():
    assert (
        decide_catalog_stage_target(
            visibility="public",
            status="draft",
            created_by=None,
            user_id=UID,
            source_group_id=None,
            collab_group_id=None,
            linked_public_id=None,
            folder_id=UUID("00000000-0000-0000-0000-0000000000f1"),
        )
        == "self"
    )


def test_public_unfiled_draft_rejected():
    try:
        decide_catalog_stage_target(
            visibility="public",
            status="draft",
            created_by=None,
            user_id=UID,
            source_group_id=None,
            collab_group_id=None,
            linked_public_id=None,
            folder_id=None,
        )
    except HTTPException as exc:
        assert exc.status_code == 400
    else:
        raise AssertionError("expected HTTPException")


def test_private_owner_stages_self():
    assert (
        decide_catalog_stage_target(
            visibility="private",
            status="draft",
            created_by=UID,
            user_id=UID,
            source_group_id=None,
            collab_group_id=None,
            linked_public_id=None,
        )
        == "self"
    )


def test_private_other_user_rejected():
    try:
        decide_catalog_stage_target(
            visibility="private",
            status="draft",
            created_by=OTHER,
            user_id=UID,
            source_group_id=None,
            collab_group_id=None,
            linked_public_id=None,
        )
    except HTTPException as exc:
        assert exc.status_code == 400
    else:
        raise AssertionError("expected HTTPException")


def test_group_contributed_source_stages_self():
    assert (
        decide_catalog_stage_target(
            visibility="group",
            status="draft",
            created_by=OTHER,
            user_id=UID,
            source_group_id=GROUP,
            collab_group_id=GROUP,
            linked_public_id=None,
        )
        == "self"
    )


def test_group_public_pointer_stages_linked():
    public_id = UUID("12345678-1234-1234-1234-123456789abc")
    assert (
        decide_catalog_stage_target(
            visibility="group",
            status="published",
            created_by=UID,
            user_id=UID,
            source_group_id=GROUP,
            collab_group_id=GROUP,
            linked_public_id=public_id,
        )
        == "linked"
    )


def test_group_source_without_matching_group_rejected():
    try:
        decide_catalog_stage_target(
            visibility="group",
            status="draft",
            created_by=UID,
            user_id=UID,
            source_group_id=GROUP,
            collab_group_id=None,
            linked_public_id=None,
        )
    except HTTPException as exc:
        assert exc.status_code == 400
    else:
        raise AssertionError("expected HTTPException")
