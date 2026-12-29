"""Compatibility tests for semantic source metadata stored in Catalog.

Catalog does not expose Intelligence workflows. These blocks remain readable
only so existing source documents round-trip safely while a separate semantic
database is designed.
"""

from app.catalog_document import normalize_document


def test_semantic_artifact_round_trips_without_spatial_api():
    doc = normalize_document(
        {
            "layerId": "DOC-1",
            "displayTitle": "CAISO Planning Guide",
            "sourceType": "document",
            "apiServiceUrl": "https://should.be.stripped/FeatureServer/0",
            "webPage": "https://caiso.com/guide",
            "artifact": {
                "contentKind": "guidance",
                "jurisdiction": "California",
                "summary": "Planning process guidance",
                "embeddingStatus": "none",
            },
            "provenance": {
                "canonicalUrl": "https://caiso.com/guide",
                "reviewStatus": "reviewed",
            },
        }
    )

    assert doc["sourceType"] == "document"
    assert doc["apiServiceUrl"] is None
    assert doc["studyBoundary"] is False
    assert doc["artifact"]["summary"] == "Planning process guidance"
    assert doc["provenance"]["reviewStatus"] == "reviewed"


def test_legacy_intelligence_blocks_are_preserved_as_compatibility_metadata():
    doc = normalize_document(
        {
            "layerId": "LAY-LEGACY",
            "displayTitle": "Legacy Source",
            "sourceType": "spatial",
            "sourceIntelligence": {
                "keywords": ["transmission"],
                "agencyFocus": "cec",
                "sourceQuality": "authoritative",
            },
            "policyProcesses": [
                {
                    "processId": "transmission_planning",
                    "role": "primary",
                }
            ],
        }
    )

    assert doc["sourceIntelligence"]["keywords"] == ["transmission"]
    assert doc["sourceIntelligence"]["agencyFocus"] == "cec"
    assert doc["policyProcesses"][0]["processId"] == "transmission_planning"
