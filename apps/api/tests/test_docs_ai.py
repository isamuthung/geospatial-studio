"""Unit tests for Docs AI URL normalize, SSRF guards, and Traverse ranking."""

from __future__ import annotations

import pytest

from app.services.docs_ai_fetch import (
    assert_url_safe_for_fetch,
    normalize_url,
    _ca_issuer_urls_from_der,
    _cert_bytes_to_pem,
    _is_tls_verify_error,
)
from app.services.docs_ai_traverse import (
    extract_leads_from_html,
    measure_html_paragraph_richness,
    richness_score_boost,
)
from app.services.docs_ai_bundle import UniquenessState, build_bundle_from_html


def test_normalize_url_strips_tracking_and_slash():
    out = normalize_url(
        "HTTPS://Example.COM/Path/Article/?utm_source=x&b=2&a=1&fbclid=zz"
    )
    assert out == "https://example.com/Path/Article?a=1&b=2"


def test_normalize_rejects_javascript():
    assert normalize_url("javascript:alert(1)") is None


def test_ssrf_blocks_localhost():
    with pytest.raises(ValueError):
        assert_url_safe_for_fetch("http://127.0.0.1/secret")
    with pytest.raises(ValueError):
        assert_url_safe_for_fetch("http://localhost:8000/x")


def test_traverse_extracts_and_ranks():
    html = """
    <html><head><title>Seed</title>
    <link rel="stylesheet" href="/css/system/components/align.module.css?x=1"/>
    </head>
    <body>
      <header><a href="/home">Home</a></header>
      <nav class="usa-nav usa-nav--epa"><a href="/menu">Menu</a></nav>
      <nav class="menu--sidenav-nav"><a href="/reports/sidenav-report">Sidenav Report</a></nav>
      <main>
        <a href="/reports/deep-energy-analysis-2024">Deep Energy Analysis 2024</a>
        <a href="https://cdn.example.com/files/study.pdf">Download PDF study</a>
        <a href="/login">Sign in</a>
        <a href="/css/foo.css">Should ignore</a>
      </main>
      <footer><a href="/privacy">Privacy</a></footer>
    </body></html>
    """
    leads = extract_leads_from_html(
        html,
        base_url="https://example.com/reports",
        intent="energy analysis",
    )
    assert leads
    assert all(".css" not in L.url for L in leads)
    top = leads[0]
    assert top.kind in {"pdf", "webpage"}
    login = next((L for L in leads if "/login" in L.url), None)
    if login:
        assert login.score < top.score
    pdf = next((L for L in leads if L.kind == "pdf"), None)
    assert pdf is not None
    assert pdf.score > 40
    assert leads[0].kind == "pdf"
    deep = next((L for L in leads if "deep-energy" in L.url), None)
    assert deep is not None
    assert deep.title == "Deep Energy Analysis 2024"
    sidenav = next((L for L in leads if "sidenav-report" in L.url), None)
    assert sidenav is not None
    assert sidenav.in_section_nav


def test_reroll_policy_keeps_content_drops_chrome():
    from app.services.docs_ai_traverse import POLICY_REROLL, merge_leads

    html = """
    <html><body>
      <header><a href="/about-epa">About EPA</a></header>
      <nav class="usa-nav"><a href="/topics">Topics</a></nav>
      <nav class="menu--sidenav-nav"><a href="/chp/what-chp">What is CHP?</a></nav>
      <main>
        <a href="/chp/chp-benefits">CHP Benefits</a>
        <a href="/sites/default/files/doc.pdf">CHP FAQ (pdf)</a>
      </main>
      <footer><a href="/privacy">Privacy</a></footer>
    </body></html>
    """
    leads = extract_leads_from_html(
        html,
        base_url="https://example.com/chp/overview",
        policy=POLICY_REROLL,
        exclude_urls={"https://example.com/chp/overview"},
    )
    urls = [L.url for L in leads]
    assert any("chp-benefits" in u for u in urls)
    assert any(u.endswith(".pdf") for u in urls)
    assert any("what-chp" in u for u in urls)
    assert not any(u.endswith("/topics") for u in urls)
    assert not any(u.endswith("/privacy") for u in urls)

    merged = merge_leads([leads, leads], policy=POLICY_REROLL)
    assert len(merged) == len({L.url for L in merged})


def test_paragraph_richness_boosts_long_articles():
    words = " ".join(["information"] * 210)
    html = f"<html><body><main><p>{words}</p><p>Short.</p></main></body></html>"
    long_n, max_w = measure_html_paragraph_richness(html)
    assert long_n >= 1
    assert max_w >= 200
    assert richness_score_boost(long_n, max_w) >= 28
    thin_n, thin_w = measure_html_paragraph_richness(
        "<html><body><main><p>Only a few words here.</p></main></body></html>"
    )
    assert thin_n == 0
    assert richness_score_boost(thin_n, thin_w) == 0


def test_bundle_quality_gate_thin_page():
    html = "<html><body><p>Hi</p></body></html>"
    uniq = UniquenessState()
    out = build_bundle_from_html(
        html,
        page_url="https://example.com/thin",
        uniqueness=uniq,
        source_id="s1",
        bundle_id="b1",
    )
    assert out["status"] == "skipped"


def test_bundle_extracts_main_prose():
    paras = "".join(
        f"<p>{'Solid information paragraph number ' + str(i) + ' with enough characters to clearly pass the quality gate threshold.'}</p>"
        for i in range(1, 5)
    )
    html = f"""
    <html><head><title>Report</title></head>
    <body>
      <nav><a href="/a">A</a><a href="/b">B</a><a href="/c">C</a></nav>
      <main><h1>Main Title</h1>{paras}</main>
    </body></html>
    """
    uniq = UniquenessState()
    out = build_bundle_from_html(
        html,
        page_url="https://example.com/report",
        uniqueness=uniq,
        source_id="s1",
        bundle_id="b1",
    )
    assert out["status"] == "ready"
    assert out["title"] == "Report"
    assert any(b.get("type") == "heading" for b in out["blocks"])
    assert sum(1 for b in out["blocks"] if b.get("type") == "paragraph") >= 2


def test_bundle_preserves_inline_links_and_box_titles():
    paras = "".join(
        f"<p>{'Solid information paragraph number ' + str(i) + ' with enough characters to clearly pass the quality gate threshold.'}</p>"
        for i in range(1, 4)
    )
    html = f"""
    <html><head><title>Report</title></head>
    <body>
      <nav class="breadcrumb"><a href="/chp">CHP Resource Center</a></nav>
      <div class="block--web-area-menu"><h2><a href="/chp">CHP Resource Center</a></h2></div>
      <main>
        {paras}
        <p>See also <a href="/reports/study-2024">this study</a> and
        <a href="https://cdn.example.com/files/appendix.pdf">the appendix (pdf)</a>
        for methodology details with enough surrounding prose.</p>
        <div class="box box--related-info">
          <div class="box__title">CHP Screening Tool</div>
          <div class="box__content">
            <p>{'A preliminary assessment of the economic feasibility of CHP is the first step in evaluating whether CHP is right for a facility with enough characters.'}</p>
          </div>
        </div>
        <table>
          <tr><th>Topic</th><th>Link</th></tr>
          <tr><td>Basics</td><td><a href="/chp/what-chp">What is CHP?</a></td></tr>
        </table>
      </main>
      <div class="l-page__footer-last-updated">Last updated on December 12, 2025</div>
    </body></html>
    """
    uniq = UniquenessState()
    out = build_bundle_from_html(
        html,
        page_url="https://example.com/report",
        uniqueness=uniq,
        source_id="s1",
        bundle_id="b1",
    )
    assert out["status"] == "ready"
    assert out.get("updatedLabel", "").startswith("Last updated")
    assert out.get("extractVersion") == 12
    texts = [(b.get("text") or "") for b in out["blocks"]]
    assert not any("Resource Center" in t for t in texts)
    boxes = [b for b in out["blocks"] if b.get("type") == "box"]
    assert boxes, "expected a box block for callout"
    assert any("Screening Tool" in (b.get("title") or "") for b in boxes)
    linked = next(
        (
            b
            for b in out["blocks"]
            if b.get("type") == "paragraph" and "this study" in (b.get("text") or "")
        ),
        None,
    )
    assert linked is not None
    segs = linked.get("segments") or []
    hrefs = [s.get("href") for s in segs if s.get("href")]
    assert any("study-2024" in (h or "") for h in hrefs)
    assert any("appendix.pdf" in (h or "") for h in hrefs)
    tables = [b for b in out["blocks"] if b.get("type") == "table"]
    assert tables
    flat_hrefs = []
    for row in tables[0].get("rows") or []:
        for cell in row:
            for s in cell.get("segments") or []:
                if s.get("href"):
                    flat_hrefs.append(s["href"])
    assert any("what-chp" in h for h in flat_hrefs)


def test_bundle_link_enrichment_pass_is_independent_of_traverse():
    """Main-content anchors are kept even when they look like TOC / on-this-page."""
    paras = "".join(
        f"<p>{'Solid information paragraph number ' + str(i) + ' with enough characters to clearly pass the quality gate threshold.'}</p>"
        for i in range(1, 4)
    )
    html = f"""
    <html><head><title>Reliability</title></head>
    <body>
      <nav class="usa-nav"><a href="/topics">Topics</a></nav>
      <main>
        <h1>Reliability</h1>
        {paras}
        <p>On this page:</p>
        <ul>
          <li><a href="#one">CHP's role providing energy reliability</a></li>
          <li><a href="#two">CHP's role providing energy resiliency</a></li>
        </ul>
        <p>As efforts continue to <a href="/chp/chps-role-decarbonization">decarbonize the energy sector</a>, cleaner options remain.</p>
      </main>
      <footer>Last updated on December 12, 2025</footer>
    </body></html>
    """
    out = build_bundle_from_html(
        html,
        page_url="https://example.com/chp/reliability",
        uniqueness=UniquenessState(),
        source_id="s1",
        bundle_id="b1",
    )
    assert out["status"] == "ready"
    assert out.get("extractVersion") == 12
    lists = [b for b in out["blocks"] if b.get("type") == "list"]
    assert lists
    hrefs = []
    for b in lists:
        for row in b.get("itemSegments") or []:
            for s in row:
                if s.get("href"):
                    hrefs.append(s["href"])
    assert any("#one" in h for h in hrefs)
    linked = [
        b
        for b in out["blocks"]
        if b.get("type") == "paragraph" and "decarbonize" in (b.get("text") or "")
    ]
    assert linked
    segs = linked[0].get("segments") or []
    assert any("decarbonization" in (s.get("href") or "") for s in segs)


def test_bundle_headings_are_never_hyperlinked():
    """Even when HTML wraps a heading in <a>, Bundle headings stay plain text."""
    paras = "".join(
        f"<p>{'Solid information paragraph number ' + str(i) + ' with enough characters to clearly pass the quality gate threshold.'}</p>"
        for i in range(1, 4)
    )
    html = f"""
    <html><head><title>Plans</title></head>
    <body><main>
      {paras}
      <ul><li><a href="#stateenergy">State energy plan</a></li></ul>
      <h3 id="stateenergy"><a href="#stateenergy">State Energy Plan</a></h3>
      <p>A <a href="/docs/plan">state energy plan</a> outlines goals with enough surrounding prose for quality.</p>
    </main></body></html>
    """
    out = build_bundle_from_html(
        html,
        page_url="https://example.com/chp/policies",
        uniqueness=UniquenessState(),
        source_id="s1",
        bundle_id="b1",
    )
    assert out["status"] == "ready"
    heading = next(
        (
            b
            for b in out["blocks"]
            if b.get("type") == "heading"
            and (b.get("text") or "") == "State Energy Plan"
        ),
        None,
    )
    assert heading is not None
    assert not (heading.get("segments") or []), "heading must not carry href segments"
    para = next(
        (
            b
            for b in out["blocks"]
            if b.get("type") == "paragraph"
            and "outlines goals" in (b.get("text") or "")
        ),
        None,
    )
    assert para is not None
    hrefs = [s.get("href") for s in (para.get("segments") or []) if s.get("href")]
    assert any("/docs/plan" in (h or "") for h in hrefs)


def test_bundle_does_not_invent_links_on_plain_duplicate_labels():
    """Same display text as an <a> elsewhere must stay plain if it was not a link."""
    paras = "".join(
        f"<p>{'Solid information paragraph number ' + str(i) + ' with enough characters to clearly pass the quality gate threshold.'}</p>"
        for i in range(1, 4)
    )
    html = f"""
    <html><head><title>Dup</title></head>
    <body>
      <main>
        {paras}
        <p>See <a href="/chp/benefits">CHP Benefits</a> for details with enough surrounding prose here.</p>
        <h2>CHP Benefits</h2>
        <p>The Primer explains reliability. Another Primer mention stays plain.</p>
        <p>{'Another solid information paragraph that must remain unlinked despite matching labels with enough characters here.'}</p>
        <p>Read the <a href="/chp/primer">Primer</a> for the only linked Primer word.</p>
      </main>
    </body></html>
    """
    out = build_bundle_from_html(
        html,
        page_url="https://example.com/chp/overview",
        uniqueness=UniquenessState(),
        source_id="s1",
        bundle_id="b1",
    )
    assert out["status"] == "ready"
    heading = next(
        (
            b
            for b in out["blocks"]
            if b.get("type") == "heading" and (b.get("text") or "") == "CHP Benefits"
        ),
        None,
    )
    assert heading is not None
    segs = heading.get("segments") or []
    assert not any(s.get("href") for s in segs), (
        "plain heading must not inherit href from a same-label link elsewhere"
    )
    primer_plain = next(
        (
            b
            for b in out["blocks"]
            if b.get("type") == "paragraph"
            and "Another Primer mention" in (b.get("text") or "")
        ),
        None,
    )
    assert primer_plain is not None
    plain_segs = primer_plain.get("segments") or []
    assert not any(s.get("href") for s in plain_segs), (
        "unlinked Primer mentions must not become hyperlinks"
    )
    primer_linked = next(
        (
            b
            for b in out["blocks"]
            if b.get("type") == "paragraph"
            and "only linked Primer" in (b.get("text") or "")
        ),
        None,
    )
    assert primer_linked is not None
    linked_segs = primer_linked.get("segments") or []
    hrefs = [s.get("href") for s in linked_segs if s.get("href")]
    assert any("primer" in (h or "").lower() for h in hrefs)
    # Exactly one linked span — the real <a>Primer</a>
    assert sum(1 for s in linked_segs if s.get("href")) == 1


def test_bundle_keeps_written_on_and_modified_dates():
    paras = "".join(
        f"<p>{'Solid information paragraph number ' + str(i) + ' with enough characters to clearly pass the quality gate threshold.'}</p>"
        for i in range(1, 5)
    )
    html = f"""
    <html><head><title>Dated</title></head>
    <body><main>{paras}</main>
    <footer>Written on January 3, 2024</footer></body></html>
    """
    out = build_bundle_from_html(
        html,
        page_url="https://example.com/dated",
        uniqueness=UniquenessState(),
        source_id="s1",
        bundle_id="b1",
    )
    assert out["status"] == "ready"
    assert "Written on" in (out.get("updatedLabel") or "")


def test_bundle_hub_page_with_link_lists_passes_quality_gate():
    html = """
    <html><head><title>Hub</title></head>
    <body><main>
      <h1>CHP Basics</h1>
      <ul>
        <li><a href="/a">What is CHP?</a></li>
        <li><a href="/b">CHP Benefits</a></li>
        <li><a href="/c">CHP Technologies</a></li>
        <li><a href="/d">CHP Policies</a></li>
        <li><a href="/e">CHP Screening Tool</a></li>
      </ul>
      <img src="/images/hub.png" alt="Hub photo" />
    </main></body></html>
    """
    out = build_bundle_from_html(
        html,
        page_url="https://example.com/hub",
        uniqueness=UniquenessState(),
        source_id="s1",
        bundle_id="b1",
    )
    assert out["status"] == "ready"
    lists = [b for b in out["blocks"] if b.get("type") == "list"]
    assert lists
    assert any(
        row and any(s.get("href") for s in row)
        for b in lists
        for row in (b.get("itemSegments") or [])
    )


def test_bundle_extracts_inline_figures_with_captions():
    paras = "".join(
        f"<p>{'Solid information paragraph number ' + str(i) + ' with enough characters to clearly pass the quality gate threshold.'}</p>"
        for i in range(1, 4)
    )
    html = f"""
    <html><head><title>With Figures</title></head>
    <body>
      <header><img src="/logo.png" alt="Site logo" width="40" height="40" /></header>
      <main>
        <h1>Diagrams</h1>
        {paras}
        <figure>
          <img src="/images/system-diagram.png" alt="System overview" />
          <figcaption>Figure 1. Combined heat and power diagram.</figcaption>
        </figure>
        <p>{'Another solid paragraph after the figure with enough characters to keep prose flowing past the figure block itself.'}</p>
        <p><img src="https://cdn.example.com/charts/emissions.svg" alt="Emissions chart" title="Annual emissions" /></p>
      </main>
      <footer><img src="/footer-badge.png" alt="Badge" /></footer>
    </body></html>
    """
    uniq = UniquenessState()
    out = build_bundle_from_html(
        html,
        page_url="https://example.com/chp",
        uniqueness=uniq,
        source_id="s1",
        bundle_id="b1",
    )
    assert out["status"] == "ready"
    figures = [b for b in out["blocks"] if b.get("type") == "figure"]
    assert len(figures) >= 1
    fig = next(
        (f for f in figures if "system-diagram" in (f.get("src") or "")),
        None,
    )
    assert fig is not None
    assert "Combined heat and power" in (fig.get("caption") or "")
    assert not any("logo.png" in (f.get("src") or "") for f in figures)
    media_srcs = " ".join(m.get("src") or "" for m in out.get("media") or [])
    assert "system-diagram" in media_srcs


def test_tls_verify_error_detects_incomplete_chain():
    assert _is_tls_verify_error(
        Exception(
            "[SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed: "
            "unable to get local issuer certificate"
        )
    )
    assert not _is_tls_verify_error(Exception("Could not connect: timed out"))


def test_aia_ca_issuers_and_der_to_pem():
    from datetime import datetime, timedelta, timezone

    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.x509.oid import AuthorityInformationAccessOID, NameOID

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "test.example")])
    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(1)
        .not_valid_before(now)
        .not_valid_after(now + timedelta(days=1))
        .add_extension(
            x509.AuthorityInformationAccess(
                [
                    x509.AccessDescription(
                        AuthorityInformationAccessOID.CA_ISSUERS,
                        x509.UniformResourceIdentifier(
                            "http://crt.example.com/ca.crt"
                        ),
                    )
                ]
            ),
            critical=False,
        )
        .sign(key, hashes.SHA256())
    )
    der = cert.public_bytes(serialization.Encoding.DER)
    assert _ca_issuer_urls_from_der(der) == ["http://crt.example.com/ca.crt"]
    pem = _cert_bytes_to_pem(der)
    assert pem is not None
    assert b"BEGIN CERTIFICATE" in pem


def _pdf_with_uri(url: str) -> bytes:
    from io import BytesIO

    from pypdf import PdfWriter
    from pypdf.annotations import Link

    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.add_annotation(
        page_number=0,
        annotation=Link(rect=(10, 10, 180, 40), url=url),
    )
    buf = BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_pdf_hyperlink_extract_and_traverse_leads():
    from app.services.docs_ai_pdf import extract_pdf_hyperlinks
    from app.services.docs_ai_traverse import extract_leads_from_pdf

    body = _pdf_with_uri("https://www.epa.gov/sites/default/files/primer.pdf")
    hits = extract_pdf_hyperlinks(body)
    assert any("epa.gov" in h["url"] for h in hits)
    leads = extract_leads_from_pdf(
        body,
        base_url="https://www.epa.gov/files/guide.pdf",
        intent="wastewater primer",
    )
    assert leads
    assert any(L.kind == "pdf" for L in leads)


def test_pdf_without_hyperlinks_returns_no_leads():
    from io import BytesIO

    from pypdf import PdfWriter

    from app.services.docs_ai_pdf import extract_pdf_hyperlinks
    from app.services.docs_ai_traverse import extract_leads_from_pdf

    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buf = BytesIO()
    writer.write(buf)
    body = buf.getvalue()
    assert extract_pdf_hyperlinks(body) == []
    assert (
        extract_leads_from_pdf(
            body, base_url="https://example.com/plain.pdf"
        )
        == []
    )
