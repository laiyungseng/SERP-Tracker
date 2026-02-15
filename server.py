"""
SERP Automation – Flask Backend
Exposes a REST API for the frontend to trigger Google SERP scraping,
and endpoints to export results as CSV or Excel.

v1.1 — Pagination, Bulk Search, naked_url
"""

import io
import time
from pathlib import Path
from urllib.parse import urlparse

import pandas as pd
from flask import Flask, jsonify, render_template, request, send_file

from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

app = Flask(
    __name__,
    template_folder="templates",
    static_folder="static",
)

BASE_DIR = Path(__file__).resolve().parent
PROFILE_DIR = BASE_DIR / "chrome-profile"   
PROFILE_DIR.mkdir(parents=True, exist_ok=True)


# ---------------------------------------------------------------------------
# Selenium helpers
# ---------------------------------------------------------------------------

def _build_driver():
    """Create a Chrome WebDriver with the project's reusable profile."""
    opts = Options()
    opts.add_argument(f"--user-data-dir={PROFILE_DIR}")
    opts.add_argument("--profile-directory=Default")
    opts.add_argument("--headless=new")
    opts.add_argument("--start-maximized")
    opts.add_argument("--disable-blink-features=AutomationControlled")
    return webdriver.Chrome(options=opts)


def _extract_naked_url(url: str) -> str:
    """Return the domain without scheme/www, e.g. 'example.com'."""
    try:
        parsed = urlparse(url)
        domain = parsed.netloc
        if domain.startswith("www."):
            domain = domain[4:]
        return domain
    except Exception:
        return url


def scrape_serp(query: str, num_results: int = 10, page: int = 1) -> dict:
    """
    Perform a Google search for *query* on the given *page* and return:
    - "results": organic results with position, title, url, naked_url, description, page_number
    - "people_also_ask": list of PAA questions
    - "page": current page number
    - "has_next_page": whether a next page exists
    - "available_pages": list of page numbers available in Google's pagination
    """
    driver = _build_driver()
    try:
        start = (page - 1) * num_results
        driver.get(
            f"https://www.google.com/search?q={query}&num={num_results}&start={start}"
        )

        WebDriverWait(driver, 15).until(
            EC.presence_of_element_located((By.CSS_SELECTOR, "div#search"))
        )

        # ── Organic results ──
        blocks = driver.find_elements(By.CSS_SELECTOR, "div#search div.MjjYud")
        results = []
        for pos, block in enumerate(blocks, 1):
            h3 = block.find_elements(By.CSS_SELECTOR, "h3")
            title = h3[0].text.strip() if h3 else ""

            a = block.find_elements(By.CSS_SELECTOR, "a:has(h3)")
            url = a[0].get_attribute("href") if a else ""

            desc_el = block.find_elements(By.CSS_SELECTOR, "div.VwiC3b")
            description = desc_el[0].text.strip() if desc_el else ""

            if title:
                actual_pos = start + pos
                results.append({
                    "position": actual_pos,
                    "title": title,
                    "url": url,
                    "naked_url": _extract_naked_url(url),
                    "description": description,
                    "page_number": page,
                })
            if len(results) >= num_results:
                break

        # ── Available pages (from Google's pagination) ──
        available_pages = [1]  # page 1 is always available
        try:
            page_links = driver.find_elements(By.CSS_SELECTOR, "div[role='navigation'] td a")
            for link in page_links:
                text = link.text.strip()
                if text.isdigit():
                    p = int(text)
                    if p not in available_pages:
                        available_pages.append(p)
            # Also check for "Next" button existence
            next_btn = driver.find_elements(By.CSS_SELECTOR, "a#pnnext")
            has_next = len(next_btn) > 0
        except Exception:
            has_next = False
        available_pages.sort()

        # ── People Also Ask (with answers) ──
        # Google PAA classes (confirmed by user inspection):
        #   Question title : span.CSkcDe
        #   Answer text    : span.hgKElc
        #   Source info    : div.Y6JuXb
        paa_items = []
        seen_questions = set()

        try:
            # Step 1: Find all PAA question titles
            title_elements = driver.find_elements(By.CSS_SELECTOR, "span.CSkcDe")

            for title_el in title_elements[:8]:
                try:
                    question = title_el.text.strip()
                    if not question or len(question) < 10 or question in seen_questions:
                        continue
                    seen_questions.add(question)

                    # Step 2: Scroll into view and click to expand the dropdown
                    try:
                        driver.execute_script(
                            "arguments[0].scrollIntoView({block:'center'});", title_el
                        )
                        time.sleep(0.3)
                        title_el.click()
                        time.sleep(2)
                    except Exception:
                        try:
                            parent = title_el.find_element(By.XPATH, "./..")
                            driver.execute_script("arguments[0].click();", parent)
                            time.sleep(2)
                        except Exception:
                            pass

                    # Step 3: Walk up the DOM from the question to find
                    # the expanded answer and source.
                    answer = ""
                    source_url = ""
                    source_title = ""

                    ancestor = title_el
                    for _ in range(8):
                        try:
                            ancestor = ancestor.find_element(By.XPATH, "./..")

                            # Look for answer text (span.hgKElc)
                            if not answer:
                                ans_els = ancestor.find_elements(
                                    By.CSS_SELECTOR, "span.hgKElc"
                                )
                                for ans_el in ans_els:
                                    # Use textContent (JS) — works even if
                                    # element is not fully visible yet
                                    txt = driver.execute_script(
                                        "return arguments[0].textContent;", ans_el
                                    ) or ""
                                    txt = txt.strip()
                                    if txt and len(txt) > 15 and txt != question:
                                        answer = txt
                                        break

                            # Fallback: try other common answer containers
                            if not answer:
                                for fallback_sel in [
                                    "div.wDYxhc",
                                    "div[data-md]",
                                    "div.LGOjhe",
                                ]:
                                    fb_els = ancestor.find_elements(
                                        By.CSS_SELECTOR, fallback_sel
                                    )
                                    for fb_el in fb_els:
                                        txt = driver.execute_script(
                                            "return arguments[0].textContent;", fb_el
                                        ) or ""
                                        txt = txt.strip()
                                        if (txt and len(txt) > 20
                                                and txt != question
                                                and not txt.startswith(question)):
                                            answer = txt
                                            break
                                    if answer:
                                        break

                            # Look for source info (div.Y6JuXb)
                            if not source_url:
                                src_els = ancestor.find_elements(
                                    By.CSS_SELECTOR, "div.Y6JuXb a[href]"
                                )
                                for src_el in src_els:
                                    href = src_el.get_attribute("href") or ""
                                    if href.startswith("http") and "google" not in href:
                                        source_url = href
                                        source_title = (
                                            src_el.text.strip()
                                            or _extract_naked_url(href)
                                        )
                                        break

                            if answer and source_url:
                                break
                        except Exception:
                            break

                    paa_items.append({
                        "question": question,
                        "answer": answer or "No answer available.",
                        "source_url": source_url,
                        "source_title": source_title,
                    })
                except Exception:
                    continue

        except Exception:
            pass

        # Fallback: try data-initq attribute
        if not paa_items:
            try:
                paa_container = driver.find_elements(By.CSS_SELECTOR, "div[data-initq]")
                for container in paa_container:
                    q = container.get_attribute("data-q")
                    if q and q not in seen_questions:
                        seen_questions.add(q)
                        paa_items.append({
                            "question": q,
                            "answer": "No answer available.",
                            "source_url": "",
                            "source_title": "",
                        })
            except Exception:
                pass

        return {
            "results": results,
            "people_also_ask": paa_items,
            "page": page,
            "has_next_page": has_next,
            "available_pages": available_pages,
        }
    finally:
        driver.quit()


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/search", methods=["POST"])
def api_search():
    """
    Accept JSON { "query": "...", "num": 10, "page": 1 }
    and return SERP results for that page.
    """
    data = request.get_json(force=True)
    query = data.get("query", "").strip()
    num = int(data.get("num", 10))
    page = int(data.get("page", 1))

    if not query:
        return jsonify({"error": "Query is required"}), 400

    try:
        scraped = scrape_serp(query, num, page)
        return jsonify({
            "query": query,
            "count": len(scraped["results"]),
            "results": scraped["results"],
            "people_also_ask": scraped["people_also_ask"],
            "page": scraped["page"],
            "has_next_page": scraped["has_next_page"],
            "available_pages": scraped["available_pages"],
        })
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


@app.route("/api/bulk-search", methods=["POST"])
def api_bulk_search():
    """
    Accept JSON { "keywords": ["kw1", "kw2", ...], "num": 10, "pages": 1 }
    Searches each keyword sequentially and returns combined results.
    """
    data = request.get_json(force=True)
    keywords = data.get("keywords", [])
    num = int(data.get("num", 10))
    pages = int(data.get("pages", 1))

    if not keywords:
        return jsonify({"error": "At least one keyword is required"}), 400

    all_results = []
    all_paa = {}

    for kw in keywords:
        kw = kw.strip()
        if not kw:
            continue
        for pg in range(1, pages + 1):
            try:
                scraped = scrape_serp(kw, num, pg)
                # Tag each result with the keyword
                for r in scraped["results"]:
                    r["keyword"] = kw
                all_results.extend(scraped["results"])
                if scraped["people_also_ask"]:
                    all_paa[kw] = scraped["people_also_ask"]
            except Exception as exc:
                all_results.append({
                    "keyword": kw,
                    "position": "-",
                    "title": f"ERROR: {exc}",
                    "url": "",
                    "naked_url": "",
                    "description": "",
                    "page_number": pg,
                })
            # Small delay between searches to avoid being blocked
            time.sleep(2)

    return jsonify({
        "count": len(all_results),
        "results": all_results,
        "people_also_ask": all_paa,
    })


@app.route("/api/export", methods=["POST"])
def api_export():
    """
    Accept JSON { "results": [...], "format": "csv"|"xlsx", "mode": "single"|"bulk" }
    and return the file for download.  SERP results only (no PAA).
    Columns depend on mode:
    - single: position, title, url, naked_url, description, page_number
    - bulk:   keyword, position, title, naked_url, description, page_number
    """
    data = request.get_json(force=True)
    results = data.get("results", [])
    fmt = data.get("format", "csv").lower()
    mode = data.get("mode", "single")

    if not results:
        return jsonify({"error": "No results to export"}), 400

    # Enforce column order based on mode
    if mode == "bulk":
        col_order = ["keyword", "position", "title", "naked_url", "description", "page_number"]
    else:
        col_order = ["position", "title", "url", "naked_url", "description", "page_number"]

    df = pd.DataFrame(results)
    df = df[[c for c in col_order if c in df.columns]]

    if fmt == "xlsx":
        buf = io.BytesIO()
        with pd.ExcelWriter(buf, engine="openpyxl") as writer:
            df.to_excel(writer, index=False, sheet_name="SERP Results")
        buf.seek(0)
        return send_file(
            buf,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name="serp_results.xlsx",
        )
    else:
        buf = io.StringIO()
        df.to_csv(buf, index=False)
        buf.seek(0)
        return send_file(
            io.BytesIO(buf.getvalue().encode("utf-8")),
            mimetype="text/csv",
            as_attachment=True,
            download_name="serp_results.csv",
        )


@app.route("/api/export-paa", methods=["POST"])
def api_export_paa():
    """
    Export People Also Ask data independently.
    Accept JSON { "items": [...], "title": "...", "format": "csv"|"xlsx" }
    Each item: { question, answer, source_url, source_title }
    """
    data = request.get_json(force=True)
    items = data.get("items", [])
    title = data.get("title", "People Also Ask")
    fmt = data.get("format", "csv").lower()

    if not items:
        return jsonify({"error": "No PAA data to export"}), 400

    df = pd.DataFrame(items)
    col_order = ["question", "answer", "source_url", "source_title"]
    df = df[[c for c in col_order if c in df.columns]]

    safe_title = "".join(c for c in title if c.isalnum() or c in " _-").strip() or "paa"
    filename = safe_title.lower().replace(" ", "_")

    if fmt == "xlsx":
        buf = io.BytesIO()
        with pd.ExcelWriter(buf, engine="openpyxl") as writer:
            df.to_excel(writer, index=False, sheet_name=title[:31])
        buf.seek(0)
        return send_file(
            buf,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name=f"{filename}.xlsx",
        )
    else:
        buf = io.StringIO()
        df.to_csv(buf, index=False)
        buf.seek(0)
        return send_file(
            io.BytesIO(buf.getvalue().encode("utf-8")),
            mimetype="text/csv",
            as_attachment=True,
            download_name=f"{filename}.csv",
        )


if __name__ == "__main__":
    app.run(debug=True, port=5000)
