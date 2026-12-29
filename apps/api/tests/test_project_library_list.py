"""Home project list is a table row, not a full workspace hydrate."""

from app.schemas import ProjectLibraryOut, ProjectOut


def test_library_out_omits_workspace_payload():
    fields = set(ProjectLibraryOut.model_fields)
    assert "study_area" not in fields
    assert "study_area_display" not in fields
    assert "layers" not in fields
    assert "onboarding" not in fields
    assert "workspace_seeded" not in fields
    assert "feature_count_total" in fields
    assert "group_name" in fields
    assert "layer_count" in fields


def test_full_project_out_still_has_workspace_fields():
    fields = set(ProjectOut.model_fields)
    assert "study_area" in fields
    assert "layers" in fields
    assert "feature_count_total" in fields
    assert "collaborative" in fields
