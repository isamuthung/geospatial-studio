from app.services.unique_names import same_label


def test_same_label_ignores_case_and_edge_space():
    assert same_label("  Big Earth Hackathon ", "big earth hackathon")
    assert not same_label("Big Earth", "Big Earth Hackathon")
