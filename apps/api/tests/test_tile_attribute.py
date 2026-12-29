from app.services.clip import mvt_attribute


def test_class_field_is_a_tile_column():
    expr, alias = mvt_attribute("WUICLASS2020")
    assert "WUICLASS2020" in expr
    assert alias == '"WUICLASS2020"'


def test_class_field_rejects_anything_that_is_not_a_name():
    assert mvt_attribute("bad name") == ("", "")
    assert mvt_attribute("a;drop") == ("", "")
    assert mvt_attribute("") == ("", "")
