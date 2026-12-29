"""Catalog folder tree helpers — depth, descendants, scope matching."""

from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import uuid4

from app.catalog_serialize import source_to_out
from app.services.catalog_folders import (
    MAX_FOLDER_DEPTH,
    depth_from_parent_map,
    descendant_ids,
    folder_scope_owner_valid,
    parent_matches_scope,
    source_fits_folder,
)


def test_private_scope_requires_owner_only():
    owner = uuid4()
    assert folder_scope_owner_valid(scope="private", owner_id=owner, group_id=None)
    assert not folder_scope_owner_valid(
        scope="private", owner_id=owner, group_id=uuid4()
    )
    assert folder_scope_owner_valid(scope="public", owner_id=None, group_id=None)
    assert folder_scope_owner_valid(scope="group", owner_id=None, group_id=uuid4())
    assert not folder_scope_owner_valid(scope="group", owner_id=owner, group_id=uuid4())


def test_parent_must_share_scope_and_owner():
    owner = uuid4()
    parent = SimpleNamespace(scope="private", owner_id=owner, group_id=None)
    assert parent_matches_scope(parent, scope="private", owner_id=owner, group_id=None)
    assert not parent_matches_scope(
        parent, scope="private", owner_id=uuid4(), group_id=None
    )
    assert not parent_matches_scope(
        parent, scope="public", owner_id=None, group_id=None
    )


def test_depth_counts_root_as_one():
    a, b = uuid4(), uuid4()
    parent_of = {a: None, b: a}
    assert depth_from_parent_map(a, parent_of) == 1
    assert depth_from_parent_map(b, parent_of) == MAX_FOLDER_DEPTH + 1


def test_descendants_include_self_and_nested():
    root, child, leaf, other = uuid4(), uuid4(), uuid4(), uuid4()
    children = {
        None: [root, other],
        root: [child],
        child: [leaf],
        other: [],
    }
    assert descendant_ids(root, children) == {root, child, leaf}
    assert descendant_ids(other, children) == {other}


def test_source_fits_matching_folder_only():
    owner = uuid4()
    group = uuid4()
    private_src = SimpleNamespace(
        visibility="private", created_by=owner, group_id=None
    )
    public_src = SimpleNamespace(
        visibility="public", created_by=None, group_id=None
    )
    group_src = SimpleNamespace(
        visibility="group", created_by=owner, group_id=group
    )
    private_folder = SimpleNamespace(scope="private", owner_id=owner, group_id=None)
    public_folder = SimpleNamespace(scope="public", owner_id=None, group_id=None)
    group_folder = SimpleNamespace(scope="group", owner_id=None, group_id=group)
    assert source_fits_folder(private_src, private_folder)
    assert not source_fits_folder(private_src, public_folder)
    assert source_fits_folder(public_src, public_folder)
    assert source_fits_folder(group_src, group_folder)
    assert not source_fits_folder(group_src, private_folder)


def test_source_fits_compares_owner_ids_as_strings():
    owner = uuid4()
    src = SimpleNamespace(
        visibility="private", created_by=str(owner), group_id=None
    )
    folder = SimpleNamespace(scope="private", owner_id=owner, group_id=None)
    assert source_fits_folder(src, folder)


def test_source_to_out_includes_folder_id():
    folder_id = uuid4()
    item = SimpleNamespace(
        id=uuid4(),
        layer_id="LAY-1",
        display_title="Fire Districts",
        original_title=None,
        description=None,
        layer_key=None,
        source_type="spatial",
        dimension="environment",
        groups=[],
        study_boundary=False,
        validated=False,
        status="published",
        visibility="private",
        document={},
        api_service_url=None,
        ingest_status="empty",
        feature_count=0,
        bbox=None,
        artifact_path=None,
        created_by=uuid4(),
        group_id=None,
        folder_id=folder_id,
        created_at=datetime(2026, 1, 1, tzinfo=UTC),
        updated_at=datetime(2026, 1, 1, tzinfo=UTC),
    )
    out = source_to_out(item)
    assert out.folderId == folder_id
