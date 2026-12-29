"""Authority ranking, sentence judgment, and bundles for Search AI intel."""

from app.services.search_ai_intel import (
    _build_bundle,
    harvest_evidence_sentences,
    high_authority_count,
    materialize_cited_text,
    parse_research_effort,
    parse_research_questions,
    rank_hits,
    score_sentence_judgment,
    score_source_authority,
    split_sentences,
)


def test_score_source_authority_gov_high():
    r = score_source_authority(
        "https://www.epa.gov/npdes/plant",
        "EPA wastewater facility",
    )
    assert r["tier"] == "high"
    assert r["score"] >= 70
    assert any("gov" in x for x in r["reasons"])


def test_score_source_authority_social_low():
    r = score_source_authority("https://www.facebook.com/someplace", "Page")
    assert r["tier"] == "low"
    assert r["score"] < 20


def test_rank_hits_prefers_entity_and_gov():
    hits = [
        {
            "url": "https://example.com/blog/random",
            "title": "Random blog post",
            "snippet": "About tourism",
        },
        {
            "url": "https://www.epa.gov/echo/plant",
            "title": "Point Loma Wastewater Treatment Plant",
            "snippet": "Point Loma facility details",
        },
        {
            "url": "https://www.sandiego.gov/public-utilities/point-loma",
            "title": "Point Loma WWTP — City of San Diego",
            "snippet": "City operates the plant",
        },
    ]
    ranked = rank_hits(hits, entity_name="Point Loma Wastewater Treatment Plant")
    assert ranked
    assert "epa.gov" in ranked[0]["url"] or "sandiego.gov" in ranked[0]["url"]
    assert high_authority_count(ranked) >= 1


def test_parse_research_questions_filters_junk():
    raw = [
        {"id": "q1", "text": "What is design capacity (MGD)?", "kind": "metric"},
        {"id": "q2", "text": "   ", "kind": "fact"},
        {"id": "q3", "text": "???", "kind": "fact"},
        {"id": "q4", "text": "Who is the operator?", "kind": "fact"},
        {"text": "a" * 300, "kind": "fact"},
    ]
    out = parse_research_questions(raw)
    assert len(out) == 2
    assert out[0]["id"] == "q1"
    assert out[0]["kind"] == "metric"
    assert out[1]["text"].startswith("Who is")


def test_parse_research_effort_profiles():
    assert parse_research_effort("deep")["maxSentences"] >= 200
    assert parse_research_effort("quick")["hopExtracts"] == 0
    assert parse_research_effort("bogus")["id"] == "standard"


def test_split_and_score_sentences():
    sents = split_sentences(
        "The Point Loma plant treats up to 240 MGD of wastewater. "
        "Click here to subscribe. "
        "The facility opened in 1963 in San Diego."
    )
    assert len(sents) >= 2
    keep = score_sentence_judgment(
        sents[0],
        entity_tokens={"point", "loma", "plant"},
        place_bits=["San Diego"],
        authority_score=80,
    )
    assert keep["keep"] is True
    junk = score_sentence_judgment(
        "Click here to subscribe today!",
        entity_tokens={"point", "loma"},
        place_bits=[],
        authority_score=80,
    )
    assert junk["keep"] is False


def test_harvest_evidence_sentences():
    extracts = [
        {
            "url": "https://www.sandiego.gov/plant",
            "title": "Point Loma WWTP",
            "text": (
                "The Point Loma Wastewater Treatment Plant treats up to 240 MGD. "
                "Secondary treatment protects the Pacific Ocean. "
                "Subscribe to our newsletter now for updates."
            ),
            "role": "extract",
        }
    ]
    ranked = [
        {
            "url": "https://www.sandiego.gov/plant",
            "title": "Point Loma WWTP",
            "authorityScore": 85,
            "snippet": "",
        }
    ]
    out = harvest_evidence_sentences(
        extracts=extracts,
        ranked_sources=ranked,
        entity_name="Point Loma Wastewater Treatment Plant",
        place_bits=["San Diego"],
        max_sentences=20,
    )
    assert len(out) >= 1
    assert any("240" in s["text"] or "MGD" in s["text"] for s in out)
    assert not any("Subscribe" in s["text"] for s in out)


def test_materialize_cited_text_assigns_markers():
    catalog = [
        {
            "id": "S1",
            "url": "https://epa.gov/a",
            "title": "EPA plant",
            "authorityTier": "high",
        },
        {
            "id": "S2",
            "url": "https://city.gov/b",
            "title": "City page",
            "authorityTier": "high",
        },
    ]
    plain, segs, refs = materialize_cited_text(
        "Capacity is 2.3 MGD [S2] and opened in 1950 [S1].",
        catalog,
    )
    assert "1" in plain or "2" in plain
    assert any(s.get("href") == "https://city.gov/b" for s in segs)
    assert len(refs) >= 2


def test_build_bundle_sentence_fact_sheet():
    bun = _build_bundle(
        bundle_id="b1",
        title="Plant",
        primary_url="https://city.gov",
        overview="The plant treats wastewater [S1].",
        catalog=[
            {
                "id": "S1",
                "url": "https://city.gov/page",
                "title": "City WWTP",
                "authorityTier": "high",
            }
        ],
        sentences=[
            {
                "id": "e1",
                "text": "The City WWTP has a design capacity of 2.3 MGD.",
                "url": "https://city.gov/page",
                "title": "City WWTP",
                "score": 70,
            }
        ],
        media=[
            {
                "src": "https://city.gov/img.jpg",
                "alt": "Aerial",
                "caption": "Plant aerial",
            }
        ],
    )
    headings = [
        b.get("text")
        for b in bun["blocks"]
        if isinstance(b, dict) and b.get("type") == "heading"
    ]
    assert "Answers" not in headings
    assert "Overview" in headings
    assert any("Evidence" in str(h) for h in headings)
    assert "Media" in headings
    assert bun["references"]
    assert any(b.get("type") == "figure" for b in bun["blocks"])


def test_backfill_capacity_from_snippet():
    from app.services.search_ai_intel import _backfill_answers_from_evidence

    answers = [
        {
            "questionId": "q-capacity",
            "text": "What is the design capacity or permitted flow (e.g. MGD)?",
            "status": "unknown",
            "answer": "",
            "citations": [],
        }
    ]
    evidence = (
        "The treatment plant was originally constructed in 1963 to treat "
        "approximately 61 mgd of sewage, whereas now, the plant is currently "
        "treating up to 240 mgd."
    )
    out = _backfill_answers_from_evidence(
        answers,
        evidence,
        [{"url": "https://example.gov/x", "title": "Example"}],
    )
    assert out[0]["status"] == "answered"
    assert "240" in out[0]["answer"] or "61" in out[0]["answer"]
