"""Unit tests for web_search query plan + ranking (no network)."""

from app.services.web_search.query_plan import plan_research_queries, plan_single_facet_query
from app.services.web_search.rank import (
    authority_score,
    diversify_by_host,
    document_boost,
    homepage_penalty,
    query_relevance,
)
from app.services.web_search.types import WebHit


def test_plan_includes_agency_domain_when_epa_mentioned():
    plan = plan_research_queries(
        "What does the EPA say about digester gas CHP at wastewater plants?"
    )
    assert plan.queries
    assert any("epa.gov" in (d or []) for d in plan.domain_filters) or any(
        "site:epa.gov" in q for q in plan.queries
    )


def test_plan_prefers_documents_when_asked():
    plan = plan_research_queries(
        "Find official PDF guidance reports on stormwater permits"
    )
    assert plan.prefer_documents is True
    assert any("pdf" in q.lower() or "report" in q.lower() for q in plan.queries)


def test_plan_not_chp_hardcoded():
    plan = plan_research_queries("Overview of urban heat islands and cool roofs")
    blob = " ".join(plan.queries).lower()
    assert "combined heat" not in blob
    assert "wastewater" not in blob


def test_gov_outranks_random_blog():
    gov, _ = authority_score("https://www.epa.gov/chp/example", "EPA fact sheet")
    blog, _ = authority_score("https://random-blog.example/post", "My thoughts")
    assert gov > blog


def test_pdf_document_boost():
    assert document_boost("https://example.gov/files/report.pdf") > 0
    assert document_boost("https://example.com/") == 0


def test_plan_skips_agency_site_when_prefer_gov_off():
    plan = plan_research_queries(
        "What does the EPA say about digester gas CHP at wastewater plants?",
        prefer_gov=False,
    )
    blob = " ".join(plan.queries).lower()
    assert "site:epa.gov" not in blob
    assert not any(d and "epa.gov" in d for d in plan.domain_filters)


def test_single_facet_adds_pdf_pass_when_documentation_asked():
    plan = plan_single_facet_query(
        "California wastewater treatment facility CHP documentation"
    )
    assert len(plan.queries) >= 2
    blob = " ".join(plan.queries).lower()
    assert "pdf" in blob or "case study" in blob
    assert plan.prefer_documents is True


def test_single_facet_skips_pdf_pass_without_docs_cue():
    plan = plan_single_facet_query(
        "urban heat islands and cool roofs",
        prefer_pdfs=False,
    )
    blob = " ".join(plan.queries).lower()
    assert "filetype:pdf" not in blob
    assert plan.prefer_documents is False


def test_query_relevance_prefers_on_topic_title():
    q = "wastewater treatment plants"
    on_topic = query_relevance(
        q,
        "Wastewater treatment plants in California",
        "NPDES permits for publicly owned treatment works",
        "https://www.epa.gov/npdes/wastewater",
    )
    homepage = query_relevance(
        q,
        "United States Environmental Protection Agency",
        "Our mission is to protect human health",
        "https://www.epa.gov/",
    )
    assert on_topic > homepage
    assert on_topic >= 0.6
    assert homepage < 0.35


def test_homepage_penalty_on_root():
    assert homepage_penalty("https://www.epa.gov/") > 0
    assert homepage_penalty("https://www.epa.gov/npdes/wastewater-treatment") == 0


def test_diversify_by_host_caps_repeats():
    hits = [
        WebHit(url=f"https://www.epa.gov/page-{i}", title=f"EPA {i}", score=1.0 - i * 0.01)
        for i in range(5)
    ] + [
        WebHit(url="https://waterboards.ca.gov/wwtp", title="State WWTP", score=0.5),
        WebHit(url="https://example.edu/treatment-plants", title="Campus plants", score=0.4),
        WebHit(url="https://who.int/water", title="WHO water", score=0.35),
    ]
    picked = diversify_by_host(hits, 5, max_per_host=2)
    hosts = [h.url.split("/")[2] for h in picked]
    assert hosts.count("www.epa.gov") <= 2
    assert len(picked) == 5
    assert any("waterboards" in h for h in hosts)
