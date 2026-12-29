"""HTML / PDF bibliographic extract for Design citations."""

from app.services.citation_meta import extract_html_citation, split_title_and_site, year_from_text


def test_html_citation_highwire_and_jsonld():
    html = """
    <html><head>
      <title>How Do Wastewater Treatment Plants Work? | SSI Aeration</title>
      <meta name="citation_author" content="Jane Garcia">
      <meta name="citation_author" content="Lee Chen">
      <meta name="citation_publication_date" content="2021-03-15">
      <meta property="og:site_name" content="SSI Aeration">
      <script type="application/ld+json">
      {"@type":"Article","headline":"How Do Wastewater Treatment Plants Work?",
       "author":{"name":"Jane Garcia"},"datePublished":"2021-03-15"}
      </script>
    </head><body><p>x</p></body></html>
    """
    cite = extract_html_citation(
        html,
        page_url="https://www.ssiaeration.com/how-wwtp-work/",
    )
    assert cite["authors"].startswith("Jane Garcia")
    assert "Lee Chen" in cite["authors"]
    assert cite["year"] == "2021"
    assert cite["siteName"] == "SSI Aeration"
    assert cite["title"] == "How Do Wastewater Treatment Plants Work?"


def test_title_pipe_splits_site_when_meta_missing():
    html = """
    <html><head><title>What is Combined Heat &amp; Power (CHP)? | Energy.gov</title>
    </head><body></body></html>
    """
    cite = extract_html_citation(html, page_url="https://www.energy.gov/eere/chp")
    assert cite["title"] == "What is Combined Heat & Power (CHP)?"
    assert cite["siteName"] == "Energy.gov"
    assert "year" not in cite
    work, site = split_title_and_site("What is Combined Heat & Power (CHP)? | Energy.gov")
    assert work.startswith("What is Combined")
    assert site == "Energy.gov"


def test_year_from_updated_label():
    html = "<html><head><title>CHP Primer</title></head><body></body></html>"
    cite = extract_html_citation(
        html,
        page_url="https://www.epa.gov/chp",
        updated_label="Last updated on December 12, 2025",
        page_title="CHP Primer",
    )
    assert cite["year"] == "2025"
    assert year_from_text("Last updated on December 12, 2025") == "2025"


def test_dc_creator_org_author():
    html = """
    <html><head>
      <title>NPDES Primer</title>
      <meta name="DC.creator" content="U.S. Environmental Protection Agency">
      <meta name="DC.date" content="2015">
      <meta name="citation_doi" content="10.1234/npdes.2015">
    </head></html>
    """
    cite = extract_html_citation(html, page_url="https://www.epa.gov/npdes")
    assert "Environmental Protection Agency" in cite["authors"]
    assert cite["year"] == "2015"
    assert cite["doi"] == "10.1234/npdes.2015"
