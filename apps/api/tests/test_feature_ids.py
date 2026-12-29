from app.services.feature_ids import (
    canonical_tab_type,
    is_sheets_derived_layer,
    tab_session_payload,
)


def test_tab_aliases_fold_to_the_id_we_write():
    assert canonical_tab_type("clean-ai") == "clean-ai"
    assert canonical_tab_type("Sheets") == "clean-ai"
    assert canonical_tab_type("sheets-ai") == "clean-ai"
    assert canonical_tab_type("dataset-ai") == "clean-ai"
    assert canonical_tab_type("locate") == "search-ai"
    assert canonical_tab_type("research") == "research-ai"
    assert canonical_tab_type("sources") == "docs-ai"
    assert canonical_tab_type("toolbox") == "spatial-tools"
    assert canonical_tab_type("basic-analysis") == "spatial-tools"
    assert canonical_tab_type("map") is None


def test_session_payload_prefers_the_key_we_write():
    tab = {"cleanAi": {"title": "kept"}, "sheets": {"title": "alias"}}
    assert tab_session_payload(tab, "clean-ai") == {"title": "kept"}
    assert tab_session_payload({"sheets": {"title": "alias"}}, "clean-ai") == {
        "title": "alias"
    }


def test_layer_prefixes_accept_the_written_key_and_the_alias():
    assert is_sheets_derived_layer("clean-ai-abc", None)
    assert is_sheets_derived_layer(None, "clean-ai:abc")
    assert is_sheets_derived_layer("sheets-abc", None)
    assert is_sheets_derived_layer(None, "sheets:abc")
    assert not is_sheets_derived_layer("catalog-1", "layer:1")
