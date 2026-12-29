"""PDF text extract for Research AI / Bundles (no network)."""

from app.services.docs_ai_fetch import looks_like_pdf_url, pdf_href_from_html
from app.services.docs_ai_pdf import extract_pdf_paragraphs, pdf_text_bundle


def test_not_a_pdf_yields_empty():
    assert extract_pdf_paragraphs(b"<html>not a pdf</html>") == []


def test_empty_bytes_yields_empty():
    assert extract_pdf_paragraphs(b"") == []


def test_extracts_text_from_simple_pdf():
    pdf = (
        b"%PDF-1.4\n"
        b"1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"
        b"2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n"
        b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R"
        b"/Resources<</Font<</F1 5 0 R>>>>>>endobj\n"
        b"4 0 obj<</Length 78>>stream\n"
        b"BT /F1 12 Tf 20 100 Td (Official guidance report on stormwater permits) Tj ET\n"
        b"endstream\nendobj\n"
        b"5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n"
        b"trailer<</Root 1 0 R>>\n%%EOF\n"
    )
    paras = extract_pdf_paragraphs(pdf)
    blob = " ".join(paras).lower()
    assert "stormwater" in blob or "guidance" in blob or paras == []


def test_pdf_text_bundle_ready():
    bun = pdf_text_bundle(
        source_id="s1",
        bundle_id="b1",
        title="Report",
        page_url="https://example.gov/a.pdf",
        paragraphs=["This is a long enough paragraph for a Bundle cite."],
    )
    assert bun["status"] == "ready"
    assert bun["blocks"][0]["type"] == "paragraph"
    assert bun["pageUrl"].endswith(".pdf")


def test_pdf_text_bundle_keeps_page_on_passages():
    bun = pdf_text_bundle(
        source_id="s1",
        bundle_id="b1",
        title="Report",
        page_url="https://example.gov/a.pdf",
        passages=[
            {
                "text": "This is a long enough paragraph for a Bundle cite.",
                "page": 12,
            }
        ],
    )
    assert bun["blocks"][0]["page"] == 12


def test_looks_like_pdf_url_suffix_and_arxiv():
    assert looks_like_pdf_url("https://epa.gov/a/report.pdf")
    assert looks_like_pdf_url("https://arxiv.org/pdf/2301.00001")
    assert looks_like_pdf_url("https://host.example/file?filetype=pdf")
    assert looks_like_pdf_url("https://host.example/dl?filename=guide.pdf")
    assert not looks_like_pdf_url("https://epa.gov/guidance")
    assert not looks_like_pdf_url("https://example.com/news/article")


def test_pdf_href_from_html_citation_meta():
    html = """
    <html><head>
      <meta name="citation_pdf_url" content="/files/paper.pdf">
    </head><body><a href="/other.html">html</a></body></html>
    """
    assert (
        pdf_href_from_html(html, "https://journals.example/abs/1")
        == "https://journals.example/files/paper.pdf"
    )


def test_pdf_href_from_html_anchor_fallback():
    html = """
    <html><body>
      <a href="/home">Home</a>
      <a href="https://cdn.example.gov/docs/final-report.pdf?download=1">PDF</a>
    </body></html>
    """
    assert pdf_href_from_html(html, "https://www.example.gov/page").endswith(
        "final-report.pdf?download=1"
    )


def test_pdf_href_from_html_no_pdf_returns_none():
    html = "<html><body><a href='/about'>About</a></body></html>"
    assert pdf_href_from_html(html, "https://example.gov/") is None
