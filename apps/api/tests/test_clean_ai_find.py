"""Dataset AI Find metrics mapping (no live Tavily)."""

from app.services.clean_ai_find import map_answers_to_find_fields


def test_map_answers_answered_and_unknown():
    fields = map_answers_to_find_fields(
        {
            "answers": [
                {
                    "questionId": "cf1",
                    "status": "answered",
                    "answer": "12.5 MGD",
                    "citations": [
                        {"url": "https://epa.gov/echo", "label": "ECHO"}
                    ],
                },
                {
                    "questionId": "cf2",
                    "status": "unknown",
                    "answer": "",
                    "citations": [],
                },
                {
                    "questionId": "cf3",
                    "status": "not_applicable",
                    "answer": "n/a",
                    "citations": [],
                },
            ]
        }
    )
    assert fields["cf1"]["status"] == "answered"
    assert fields["cf1"]["value"] == "12.5 MGD"
    assert fields["cf1"]["url"] == "https://epa.gov/echo"
    assert fields["cf2"]["status"] == "unknown"
    assert fields["cf2"]["value"] is None
    assert fields["cf3"]["status"] == "unknown"


def test_map_answers_empty_answered_becomes_unknown():
    fields = map_answers_to_find_fields(
        {"answers": [{"questionId": "cf1", "status": "answered", "answer": ""}]}
    )
    assert fields["cf1"]["status"] == "unknown"
    assert fields["cf1"]["value"] is None
