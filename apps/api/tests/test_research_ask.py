"""Unit tests for Research AI chunk retrieve + citation shaping."""

from __future__ import annotations

import re

import pytest

from app.services.research_ask import (
    chunk_bundle_text,
    citations_from_answer_markers,
    retrieve_chunks,
    renumber_citations_by_appearance,
    score_chunk,
    segments_with_pages,
    stuff_sources,
    page_for_quote,
    expand_source_into_page_passages,
    rebind_markers_to_passages,
    strip_markdown_bold,
    _fallback_summary,
    _is_refusal_stub,
    _parse_model_content,
    _style_instructions,
    _style_limits,
)


def test_chunk_bundle_text_splits_long_text():
    text = ("Sentence one about wastewater. " * 40) + ("Sentence two about permits. " * 40)
    chunks = chunk_bundle_text(text, size=200, overlap=40)
    assert len(chunks) >= 2
    assert all(len(c) <= 220 for c in chunks)


def test_retrieve_chunks_ranks_relevant_passage():
    sources = [
        {
            "bundleId": "a",
            "title": "A",
            "url": None,
            "text": "The Point Loma plant treats wastewater with anaerobic digesters.",
        },
        {
            "bundleId": "b",
            "title": "B",
            "url": None,
            "text": "Unrelated parks and recreation scheduling notes.",
        },
    ]
    hits = retrieve_chunks("Point Loma wastewater digesters", sources, max_chunks=4)
    assert hits
    assert hits[0]["bundleId"] == "a"


def test_score_chunk_overlap():
    q = {"point", "loma", "wastewater"}
    assert score_chunk(q, "Point Loma wastewater plant") > score_chunk(
        q, "completely unrelated topic"
    )


def test_fallback_summary_has_inline_markers():
    cleaned = [
        {
            "bundleId": "bun-1",
            "title": "Source One",
            "url": "https://example.com",
            "text": "Alpha passage about the facility.",
        },
        {
            "bundleId": "bun-2",
            "title": "Source Two",
            "url": None,
            "text": "Beta passage about the permit.",
        },
    ]
    out = _fallback_summary("summarize", cleaned)
    assert "[[1]]" in out["answer"]
    assert out["citations"][0]["n"] == 1
    assert out["notFoundInScope"] is False


@pytest.mark.asyncio
async def test_ask_over_bundles_no_key_fallback(monkeypatch):
    from app.services import research_ask as mod

    class S:
        openai_api_key = ""
        catalog_ai_model = "gpt-4o-mini"

    monkeypatch.setattr(mod, "get_settings", lambda: S())
    out = await mod.ask_over_bundles(
        question="Summarize these bundles",
        mode="general",
        sources=[
            {
                "bundleId": "bun-1",
                "title": "PL",
                "text": "Point Loma Wastewater Treatment Plant treats sewage in San Diego.",
                "mediaKind": "webpage",
            }
        ],
    )
    assert out["notFoundInScope"] is False
    assert out["citations"]
    assert "[[1]]" in out["answer"] or out["citations"][0]["bundleId"] == "bun-1"


@pytest.mark.asyncio
async def test_source_notes_stuffs_one_long_source(monkeypatch):
    from app.services import research_ask as mod

    class S:
        openai_api_key = ""
        catalog_ai_model = "gpt-4o-mini"

    monkeypatch.setattr(mod, "get_settings", lambda: S())
    body = "Point Loma treats wastewater with anaerobic digesters. " * 120
    out = await mod.ask_over_bundles(
        question="How does the plant treat wastewater?",
        mode="general",
        style="source_notes",
        sources=[
            {
                "bundleId": "bun-1",
                "title": "PL",
                "text": body,
                "mediaKind": "webpage",
            }
        ],
    )
    assert out["citations"]
    assert out["citations"][0]["bundleId"] == "bun-1"
    assert "[[1]]" in out["answer"]


def test_retrieve_chunks_unions_facet_query_tokens():
    sources = [
        {
            "bundleId": "tech",
            "title": "CHP primer",
            "text": "Combined heat and power (CHP) recovers biogas heat at wastewater treatment plants.",
        },
        {
            "bundleId": "money",
            "title": "CWSRF",
            "text": "The Clean Water State Revolving Fund offers low-interest loans for upgrades.",
        },
    ]
    hits = retrieve_chunks(
        "California wastewater CHP",
        sources,
        extra_queries=["Clean Water State Revolving Fund financing loans"],
        max_chunks=6,
    )
    ids = {h["bundleId"] for h in hits}
    assert "tech" in ids
    assert "money" in ids


def test_renumber_citations_follow_reading_order():
    answer = "CHP recovers heat.[[17]] SRF loans exist.[[2]] CWSRF is a program.[[17]]"
    cites = [
        {"n": 17, "bundleId": "a", "label": "CHP", "quote": "heat"},
        {"n": 2, "bundleId": "b", "label": "SRF", "quote": "loans"},
    ]
    text, out = renumber_citations_by_appearance(answer, cites)
    assert text == "CHP recovers heat.[[1]] SRF loans exist.[[2]] CWSRF is a program.[[1]]"
    assert [c["n"] for c in out] == [1, 2]
    assert out[0]["bundleId"] == "a"
    assert out[1]["bundleId"] == "b"


def test_citations_from_markers_use_passage_index():
    passages = [
        {"bundleId": "a", "title": "One", "url": None, "text": "alpha sentence here"},
        {"bundleId": "b", "title": "Two", "url": "https://ex.test", "text": "beta sentence here"},
    ]
    cites = citations_from_answer_markers("Hello.[[2]] More.[[2]]", passages)
    assert len(cites) == 1
    assert cites[0]["n"] == 2
    assert cites[0]["bundleId"] == "b"


def test_rebind_markers_spreads_dumped_one_across_pages():
    passages = [
        {
            "bundleId": "epa",
            "title": "Primer",
            "url": None,
            "text": "Screens capture rags and plastics at the headworks. Grit chambers remove sand.",
            "page": 8,
        },
        {
            "bundleId": "epa",
            "title": "Primer",
            "url": None,
            "text": "Primary clarifiers settle heavier solids and skim floating scum from the surface.",
            "page": 9,
        },
        {
            "bundleId": "epa",
            "title": "Primer",
            "url": None,
            "text": "Aeration basins grow microorganisms that consume biochemical oxygen demand.",
            "page": 12,
        },
    ]
    answer = (
        "Screens pull rags out of the influent.[[1]] "
        "Clarifiers settle solids as sludge.[[1]] "
        "Microorganisms in aeration consume organic matter.[[1]]"
    )
    text, cites = rebind_markers_to_passages(answer, passages)
    ns = [int(n) for n in re.findall(r"\[\[(\d+)\]\]", text)]
    assert ns == [1, 2, 3]
    assert [c.get("page") for c in cites] == [8, 9, 12]
    assert "rags" in (cites[0].get("quote") or "").lower()
    assert "clarifiers" in (cites[1].get("quote") or "").lower()


def test_rebind_skips_catch_all_faq_for_specific_claims():
    faq = (
        "The main stages are preliminary treatment, primary treatment, "
        "secondary biological treatment, secondary clarification, tertiary "
        "treatment when needed, disinfection, effluent discharge or reuse, "
        "and sludge treatment."
    )
    passages = [
        {"bundleId": "w", "title": "How", "url": None, "text": faq},
        {
            "bundleId": "w",
            "title": "How",
            "url": None,
            "text": (
                "Operators watch biochemical oxygen demand (BOD) because high "
                "BOD raises oxygen demand and biomass growth in the aeration basin."
            ),
        },
        {
            "bundleId": "w",
            "title": "How",
            "url": None,
            "text": (
                "Total suspended solids (TSS) leaving the secondary clarifier "
                "show whether sludge settleability is under control."
            ),
        },
        {
            "bundleId": "w",
            "title": "How",
            "url": None,
            "text": (
                "Dissolved oxygen in the aeration basin is kept high enough "
                "for the microorganisms but not so high that energy is wasted."
            ),
        },
    ]
    answer = (
        "BOD measures organic load on the plant.[[1]] "
        "TSS indicates solids capture in the clarifier.[[1]] "
        "Dissolved oxygen is a key aeration setpoint.[[1]]"
    )
    text, cites = rebind_markers_to_passages(answer, passages)
    ns = [int(n) for n in re.findall(r"\[\[(\d+)\]\]", text)]
    assert ns == [2, 3, 4]
    quotes = " ".join((c.get("quote") or "") for c in cites).lower()
    assert "biochemical oxygen demand" in quotes or "bod" in quotes
    assert "suspended solids" in quotes or "tss" in quotes
    assert "dissolved oxygen" in quotes
    assert "main stages are" not in quotes


def test_segments_with_pages_and_citation_page():
    segs = segments_with_pages(
        "Title\n[p.3] Heat recovery on page three.\n[p.11] Financing on page eleven."
    )
    by_page = {p: t for p, t in segs if p}
    assert "Heat recovery" in by_page[3]
    assert "Financing" in by_page[11]

    sources = [
        {
            "bundleId": "pdf",
            "title": "EPA",
            "url": "https://ex.test/a.pdf",
            "mediaKind": "pdf",
            "text": (
                "[p.12] Combined heat and power at wastewater plants recovers "
                "thermal energy from biogas."
            ),
        }
    ]
    hits = retrieve_chunks(
        "combined heat power wastewater biogas", sources, max_chunks=4
    )
    assert hits
    assert hits[0].get("page") == 12

    cites = citations_from_answer_markers(
        "CHP recovers heat.[[1]]",
        [
            {
                "bundleId": "pdf",
                "title": "EPA",
                "url": None,
                "text": "recovers thermal energy",
                "page": 12,
            }
        ],
    )
    assert cites[0]["page"] == 12


def test_parse_model_content_markdown_and_json():
    md = _parse_model_content("## Financing\n\nSRF loans exist.[[1]]")
    assert md["answer"].startswith("## Financing")
    js = _parse_model_content('{"answer": "Short.[[1]]", "notFound": false}')
    assert js["answer"] == "Short.[[1]]"


def test_report_style_forbids_json_and_demands_headings():
    note = _style_instructions("report")
    lowered = note.lower()
    assert "json" in lowered
    assert "##" in note
    assert "700" in note or "1400" in note


def test_source_notes_and_section_styles_are_deep():
    notes = _style_instructions("source_notes").lower()
    assert "1–2 short paragraphs" not in notes
    assert "[[1]]" in notes
    assert "250" in notes
    section = _style_instructions("section").lower()
    assert "1–2 short paragraphs" not in section
    assert "400" in section
    assert "##" in _style_instructions("section")
    limits_notes = _style_limits("source_notes")
    assert limits_notes.get("stuff") == 1
    assert limits_notes["max_tokens"] >= 1500
    limits_section = _style_limits("section")
    assert limits_section.get("stuff") == 1
    assert limits_section["max_tokens"] >= 3500


def test_answer_style_is_conversational_cited_chat():
    note = _style_instructions("answer").lower()
    assert "notebooklm" in note or "gemini" in note
    assert "cite" in note


def test_parse_model_content_strips_bold():
    out = _parse_model_content(
        "Uses **preliminary treatment** then **primary treatment**.",
    )
    assert "**" not in out["answer"]
    assert "preliminary treatment" in out["answer"]
    assert strip_markdown_bold("**16,000** plants") == "16,000 plants"


def test_source_brief_has_no_inline_cites():
    note = _style_instructions("source_brief").lower()
    assert "[[n]]" in note or "do not use" in note
    assert "paragraph" in note
    assert "bold" in note or "asterisk" in note
    limits = _style_limits("source_brief")
    assert limits.get("stuff") == 1
    assert limits["max_tokens"] <= 500


def test_source_qa_points_to_page_and_chapter():
    note = _style_instructions("source_qa").lower()
    assert "page" in note
    assert "chapter" in note or "section" in note
    assert "blockquote" in note or ">" in note
    assert "table" in note
    assert "[[n]]" in note
    assert "900" in note or "1800" in note
    limits = _style_limits("source_qa")
    assert limits.get("stuff") == 1
    assert limits["max_tokens"] >= 4000
    assert limits["max_chars"] >= 80_000


def test_expand_source_into_page_passages():
    page = "Preliminary treatment screens grit and debris from the influent. " * 8
    stuffed = [
        {
            "bundleId": "epa",
            "title": "Primer",
            "url": "https://epa.gov/x.pdf",
            "text": (
                f"[p.8] {page}\n"
                f"[p.9] Primary clarifiers settle solids from the flow. {page}\n"
                f"[p.12] Secondary treatment uses activated sludge. {page}"
            ),
            "mediaKind": "pdf",
        }
    ]
    out = expand_source_into_page_passages(stuffed)
    assert len(out) >= 3
    pages = [x.get("page") for x in out]
    assert 8 in pages and 12 in pages
    assert all(x["bundleId"] == "epa" for x in out)


def test_expand_source_keeps_tiny_unpaged_blob():
    stuffed = [
        {
            "bundleId": "a",
            "title": "A",
            "url": None,
            "text": "No page markers here, just one extract blob.",
        }
    ]
    assert expand_source_into_page_passages(stuffed) == stuffed


def test_expand_webpage_into_paragraph_passages():
    stuffed = [
        {
            "bundleId": "web",
            "title": "How plants work",
            "url": "https://turn2engineering.com/x",
            "text": (
                "By Editorial Team Updated May 6 2026 15 min read\n\n"
                "Key takeaways: plants clean used water with a treatment train.\n\n"
                "Preliminary treatment screens rags and grit chambers remove sand from influent.\n\n"
                "Primary clarifiers settle heavier solids and skim floating scum from the surface.\n\n"
                "Secondary treatment uses aeration basins and activated sludge microorganisms.\n\n"
                "Tertiary treatment filters and disinfects the effluent before discharge."
            ),
        }
    ]
    out = expand_source_into_page_passages(stuffed)
    assert len(out) >= 4
    blob = " ".join(x["text"] for x in out).lower()
    assert "grit chambers" in blob
    assert "activated sludge" in blob


def test_verbatim_cite_quote_uses_source_sentence():
    passages = [
        {
            "bundleId": "web",
            "title": "How",
            "url": None,
            "text": "By Editorial Team Updated May 6 2026 15 min read",
        },
        {
            "bundleId": "web",
            "title": "How",
            "url": None,
            "text": (
                "Screens capture rags and plastics. Grit chambers remove sand "
                "and gravel so downstream equipment is not damaged."
            ),
        },
    ]
    answer = (
        "Preliminary treatment protects equipment.\n"
        "> Screens capture rags and plastics. Grit chambers remove sand and gravel "
        "so downstream equipment is not damaged.\n"
        "[[2]]"
    )
    cites = citations_from_answer_markers(answer, passages)
    assert len(cites) == 1
    assert cites[0]["n"] == 2
    quote = (cites[0].get("quote") or "").lower()
    assert "grit chambers" in quote
    assert "15 min read" not in quote


def test_stuff_sources_keeps_long_extract():
    body = ("Combined heat and power recovers biogas. " * 80) + "[p.12] Thermal energy on page twelve is cited here."
    assert len(body) > 2000
    out = stuff_sources(
        [{"bundleId": "pdf", "title": "EPA", "url": None, "text": body, "mediaKind": "pdf"}],
        max_sources=1,
        max_chars_each=40_000,
        max_total_chars=40_000,
    )
    assert len(out) == 1
    assert len(out[0]["text"]) > 2000
    assert "page twelve" in out[0]["text"]


def test_page_for_quote_from_prefixed_extract():
    body = "[p.3] Heat recovery on page three.\n[p.11] Financing on page eleven is described."
    assert page_for_quote(body, "Financing on page eleven is described") == 11
    assert page_for_quote(body, "Heat recovery on page three") == 3


def test_refusal_stub_detects_notfound_and_empty_passages():
    assert _is_refusal_stub("notFound")
    assert _is_refusal_stub("Not found.[[3]]")
    assert _is_refusal_stub(
        "The provided passages do not contain specific information "
        "regarding California wastewater treatment facility combined heat "
        "and power documentation. Therefore, I cannot provide the requested details."
    )
    assert not _is_refusal_stub(
        "Encina Wastewater Authority installed a 3 MW CHP system in 2012 "
        "to use digester gas on-site.[[1]] The upgrade was funded in part "
        "by a self-generation incentive.[[2]]"
    )


def test_ask_source_accepts_text_over_24k():
    from app.routers.research_ai import AskSourceIn

    row = AskSourceIn(bundleId="bun-1", title="Long", text="x" * 50_000)
    assert len(row.text) == 50_000


def test_ask_request_keeps_followup_history_off_question():
    from pydantic import ValidationError

    from app.routers.research_ai import AskRequest

    prior = "A" * 1800
    req = AskRequest(
        question="How do wastewater treatment systems work at a high level?",
        mode="general",
        style="source_qa",
        sources=[
            {
                "bundleId": "epa",
                "title": "Primer",
                "text": "Screens remove rags. Primary clarifiers settle solids. " * 20,
            }
        ],
        history=[
            {"role": "user", "content": "How do wastewater treatment systems work?"},
            {"role": "assistant", "content": prior},
        ],
    )
    assert len(req.question) < 4000
    assert req.history[1].content == prior
    try:
        AskRequest(
            question=("Q" * 4001),
            mode="general",
            style="source_qa",
            sources=[{"bundleId": "epa", "title": "Primer", "text": "enough text here"}],
        )
        raise AssertionError("expected question max_length to reject")
    except ValidationError:
        pass
