"""Staged layer cards pack in a tight 2-column grid under Map 1."""

from app.services.workspace import _place_under_map


def test_five_layers_pack_three_and_two():
    map_block = {
        "x": 990,
        "y": 448,
        "w": 420,
        "h": 320,
        "stack": [{"id": "on-map"}],
    }
    existing: list[dict] = []
    blocks = []
    for _ in range(5):
        x, y = _place_under_map(map_block, existing)
        block = {"x": x, "y": y, "w": 340, "h": 52}
        blocks.append(block)
        existing.append(block)

    xs = sorted({b["x"] for b in blocks})
    assert len(xs) == 2
    col0 = [b for b in blocks if b["x"] == xs[0]]
    col1 = [b for b in blocks if b["x"] == xs[1]]
    assert len(col0) == 3
    assert len(col1) == 2

    ys0 = sorted(b["y"] for b in col0)
    assert ys0[1] - ys0[0] <= 70
    assert min(b["y"] for b in blocks) < map_block["y"] + 200


def test_place_under_map_skips_occupied_slot():
    map_block = {"x": 990, "y": 448, "w": 420, "h": 106, "stack": []}
    first_x, first_y = _place_under_map(map_block, [])
    occupied = {"x": first_x, "y": first_y, "w": 340, "h": 52}
    second_x, second_y = _place_under_map(map_block, [occupied])
    assert (second_x, second_y) != (first_x, first_y)
    assert second_y == first_y
    assert second_x != first_x
