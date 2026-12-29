"""Research planner follows the prompt: 1 ask → 1 facet, N asks → N (≤8)."""

import pytest

from app.services.research_plan import (
    _align_plan_to_prompt,
    _ask_budget,
    _ensure_min_facets,
    _heuristic_plan,
    _split_prompt_parts,
    heuristic_research_label,
    plan_research_subqueries,
)


WWTP_PROMPT = (
    "Research what wastewater treatment plants that have combined heat and "
    "power systems do. Expalin the process of WWTP and then how the CHP "
    "technoolgy leverages it. What kind of energy can get produced , and what "
    "facilitiy metrics and critera are good candidates for upgrading? whaht "
    "financing mechanisms exist?"
)

CA_CHP_FACILITY_PROMPT = (
    "Can you search for a wastewater treatment facility in California that "
    "has combined heat and power that has good documentation on it? walk me "
    "through the history of that upgrade and why that facility did CHP?"
)


def test_split_wwtp_prompt_into_several_parts():
    parts = _split_prompt_parts(WWTP_PROMPT)
    blob = " ".join(parts).lower()
    assert len(parts) >= 3
    assert "financ" in blob or "financing" in blob


def test_heuristic_plan_follows_compound_prompt():
    plan = _heuristic_plan(WWTP_PROMPT)
    assert 3 <= len(plan) <= 8
    hard = sum(1 for p in plan if p["hard"])
    assert hard <= 2


def test_align_does_not_force_four_when_one_on_prompt():
    q = "What is biogas used for at wastewater plants?"
    out = _ensure_min_facets(
        q,
        [{"query": "biogas use at wastewater plants", "rationale": "x", "hard": False}],
    )
    assert len(out) == 1
    assert "biogas" in out[0]["query"].lower()


def test_short_lookup_stays_one():
    plan = _heuristic_plan("What is biogas?")
    assert len(plan) == 1
    assert "biogas" in plan[0]["query"].lower()


def test_long_single_question_is_not_padded_to_three():
    q = (
        "What is the structure of California's environmental protection "
        "legislation including how agencies relate to one another across "
        "air water and toxics programs in the state?"
    )
    min_n, max_n = _ask_budget(q)
    assert min_n == 1
    assert max_n == 1
    assert len(_heuristic_plan(q)) == 1


def test_numbered_asks_become_that_many_facets():
    q = (
        "1. What is CRISPR? 2. How is it used in agriculture? "
        "3. What are the main safety concerns? 4. Who regulates it in the US? "
        "5. What are recent commercial applications?"
    )
    plan = _heuristic_plan(q)
    assert len(plan) == 5


def test_unrelated_topic_is_not_padded_with_chp_or_finance():
    plan = _heuristic_plan("Who invented the printing press and when?")
    blob = " ".join(p["query"] for p in plan).lower()
    assert "chp" not in blob
    assert "biogas" not in blob
    assert "revolving funds" not in blob
    assert 1 <= len(plan) <= 2


def test_ca_chp_facility_prompt_splits_find_history_why():
    parts = _split_prompt_parts(CA_CHP_FACILITY_PROMPT)
    blob = " ".join(parts).lower()
    assert 2 <= len(parts) <= 3
    assert "documentation" in blob or "facility" in blob
    assert "history" in blob or "upgrade" in blob
    assert "why" in blob
    min_n, max_n = _ask_budget(CA_CHP_FACILITY_PROMPT)
    assert min_n == 1
    assert max_n == len(parts)
    plan = _heuristic_plan(CA_CHP_FACILITY_PROMPT)
    joined = " ".join(p["query"] for p in plan).lower()
    assert "benefit" not in joined
    assert "funding" not in joined
    assert "npdes" not in joined
    assert len(plan) == len(parts)


def test_align_drops_invented_benefits_and_funding():
    padded = [
        {
            "query": "California wastewater CHP facility documentation",
            "rationale": "find",
            "hard": True,
        },
        {
            "query": "History of that CHP upgrade at a California WWTP",
            "rationale": "history",
            "hard": True,
        },
        {
            "query": "Benefits of Combined Heat and Power in Wastewater Treatment",
            "rationale": "pad",
            "hard": False,
        },
        {
            "query": "California Energy Commission CHP Funding Programs",
            "rationale": "pad",
            "hard": False,
        },
        {
            "query": "California EPA regulations on wastewater treatment and CHP",
            "rationale": "pad",
            "hard": False,
        },
    ]
    out = _align_plan_to_prompt(CA_CHP_FACILITY_PROMPT, padded)
    blob = " ".join(p["query"] for p in out).lower()
    assert 2 <= len(out) <= 3
    assert "benefit" not in blob
    assert "funding" not in blob
    assert "npdes" not in blob
    assert "commission" not in blob
    assert "documentation" in blob or "history" in blob


def test_align_drops_invented_characteristics_angle():
    padded = [
        {
            "query": "California wastewater CHP facility documentation",
            "rationale": "find",
            "hard": True,
        },
        {
            "query": "Characteristics of Wastewater Treatment Facilities with Combined Heat and Power",
            "rationale": "pad",
            "hard": False,
        },
        {
            "query": "Funding Mechanisms for Upgrading Wastewater Treatment Plants with CHP",
            "rationale": "pad",
            "hard": False,
        },
    ]
    out = _align_plan_to_prompt(CA_CHP_FACILITY_PROMPT, padded)
    blob = " ".join(p["query"] for p in out).lower()
    assert len(out) == 1
    assert "characteristic" not in blob
    assert "funding" not in blob


@pytest.mark.asyncio
async def test_plan_skips_identity_chat():
    out = await plan_research_subqueries("What is your purpose?")
    assert out["subqueries"] == []
    assert out.get("intent") == "chat"
    out2 = await plan_research_subqueries("what do you do?")
    assert out2["subqueries"] == []
    assert out2.get("intent") == "chat"


def test_heuristic_research_label_is_concise():
    label = heuristic_research_label(
        "Research what wastewater treatment plants that have combined heat "
        "and power systems do?"
    )
    assert len(label["title"]) <= 48
    assert " " in label["title"]
    assert label["title"][0].isupper()
    assert "wastewater" in label["keywords"] or "wwtp" in label["keywords"]
    keys = " ".join(label["keywords"])
    assert "research" not in keys
    assert "what" not in keys
