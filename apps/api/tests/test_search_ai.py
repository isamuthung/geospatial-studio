"""Search AI confidence scoring."""

from app.services.search_ai import score_tier


def test_score_tier_join_is_high():
    tier, evidence, chosen = score_tier(
        candidates=[
            {
                "provider": "join",
                "lat": 37.0,
                "lng": -120.0,
                "label": "Plant",
            }
        ],
        bias_bbox=(-124.5, 32.5, -114.0, 42.0),
        require_study=False,
        in_study=None,
    )
    assert tier == "high"
    assert evidence["join_hit"] is True
    assert chosen and chosen["provider"] == "join"


def test_score_tier_agreeing_providers_high():
    tier, evidence, chosen = score_tier(
        candidates=[
            {
                "provider": "places",
                "lat": 37.7749,
                "lng": -122.4194,
                "label": "A",
            },
            {
                "provider": "nominatim",
                "lat": 37.7750,
                "lng": -122.4195,
                "label": "B",
            },
        ],
        bias_bbox=(-124.5, 32.5, -114.0, 42.0),
        require_study=False,
        in_study=None,
    )
    assert tier == "high"
    assert evidence["provider_agree"] is True
    assert chosen


def test_score_tier_outside_bbox_low():
    tier, evidence, chosen = score_tier(
        candidates=[
            {
                "provider": "places",
                "lat": 40.7,
                "lng": -74.0,
                "label": "NYC",
            }
        ],
        bias_bbox=(-124.5, 32.5, -114.0, 42.0),
        require_study=False,
        in_study=None,
    )
    assert tier == "low"
    assert evidence["in_scope"] is False
    assert chosen


def test_score_tier_empty_unresolved():
    tier, evidence, chosen = score_tier(
        candidates=[],
        bias_bbox=None,
        require_study=False,
        in_study=None,
    )
    assert tier == "unresolved"
    assert chosen is None
