/* ==========================================================================
   SERP Tracker — Application Logic  (v1.1)
   Pagination with append · Bulk multi-keyword search
   ========================================================================== */

(function () {
    "use strict";

    // ── DOM references — Single Mode ──
    const form = document.getElementById("search-form");
    const input = document.getElementById("search-input");
    const numSelect = document.getElementById("num-results");
    const searchBtn = document.getElementById("search-btn");
    const resultsSection = document.getElementById("results-section");
    const resultsQuery = document.getElementById("results-query");
    const resultsCount = document.getElementById("results-count");
    const resultsBody = document.getElementById("results-body");
    const btnCsv = document.getElementById("btn-csv");
    const btnXlsx = document.getElementById("btn-xlsx");
    const paaSection = document.getElementById("paa-section");
    const paaList = document.getElementById("paa-list");
    const paaTitle = document.getElementById("paa-title");
    const paaBtnCsv = document.getElementById("paa-btn-csv");
    const paaBtnXlsx = document.getElementById("paa-btn-xlsx");
    const pagination = document.getElementById("pagination");
    const paginationBtns = document.getElementById("pagination-buttons");

    // ── DOM references — Bulk Mode ──
    const bulkForm = document.getElementById("bulk-form");
    const bulkInput = document.getElementById("bulk-input");
    const bulkNumSelect = document.getElementById("bulk-num-results");
    const bulkPagesSelect = document.getElementById("bulk-pages");
    const bulkSearchBtn = document.getElementById("bulk-search-btn");
    const bulkSection = document.getElementById("bulk-results-section");
    const bulkCount = document.getElementById("bulk-results-count");
    const bulkBody = document.getElementById("bulk-results-body");
    const bulkBtnCsv = document.getElementById("bulk-btn-csv");
    const bulkBtnXlsx = document.getElementById("bulk-btn-xlsx");

    // ── DOM references — Shared ──
    const loadingState = document.getElementById("loading-state");
    const loadingText = document.getElementById("loading-text");
    const loadingSubtext = document.getElementById("loading-subtext");
    const errorState = document.getElementById("error-state");
    const errorMsg = document.getElementById("error-message");
    const modeSwitch = document.getElementById("mode-switch");
    const modeLabelSingle = document.getElementById("mode-label-single");
    const modeLabelBulk = document.getElementById("mode-label-bulk");

    // ── State ──
    let currentQuery = "";
    let currentResults = [];   // accumulated across pages (append mode)
    let currentPAA = [];
    let loadedPages = new Set();
    let availablePages = [];
    let bulkResults = [];
    let bulkPAA = {};
    let isBulkMode = false;

    // ── Helpers ──

    function showOnly(section) {
        [loadingState, errorState, resultsSection, bulkSection].forEach(el =>
            el.classList.add("hidden")
        );
        if (section) section.classList.remove("hidden");
    }

    function showError(msg) {
        errorMsg.textContent = msg;
        showOnly(errorState);
    }

    function truncate(str, max = 120) {
        if (!str) return "—";
        return str.length > max ? str.slice(0, max) + "…" : str;
    }

    function displayUrl(url) {
        try {
            const u = new URL(url);
            return u.hostname + u.pathname.replace(/\/$/, "");
        } catch {
            return url;
        }
    }

    function escapeHtml(str) {
        const div = document.createElement("div");
        div.textContent = str;
        return div.innerHTML;
    }

    // ── Mode Toggle ──

    function setMode(bulk) {
        isBulkMode = bulk;
        if (bulk) {
            form.classList.add("hidden");
            bulkForm.classList.remove("hidden");
            modeLabelBulk.classList.add("mode-toggle__label--active");
            modeLabelSingle.classList.remove("mode-toggle__label--active");
            resultsSection.classList.add("hidden");
        } else {
            form.classList.remove("hidden");
            bulkForm.classList.add("hidden");
            modeLabelSingle.classList.add("mode-toggle__label--active");
            modeLabelBulk.classList.remove("mode-toggle__label--active");
            bulkSection.classList.add("hidden");
        }
    }

    modeSwitch.addEventListener("change", () => setMode(modeSwitch.checked));
    setMode(false); // default: single

    // ══════════════════════════════════════════════════════════
    //  SINGLE MODE
    // ══════════════════════════════════════════════════════════

    /** Render (or append) rows into the single-mode results table. */
    function renderSingleRows(results, append) {
        if (!append) {
            resultsBody.innerHTML = "";
        }

        const existingCount = resultsBody.children.length;

        results.forEach((r, i) => {
            const tr = document.createElement("tr");
            tr.style.animationDelay = `${(existingCount + i) * 0.03}s`;

            const isTop3 = r.position <= 3;

            tr.innerHTML = `
                <td>
                    <span class="pos-badge ${isTop3 ? "pos-badge--top3" : ""}">${r.position}</span>
                </td>
                <td class="cell-title">${escapeHtml(truncate(r.title, 80))}</td>
                <td>
                    <a class="cell-url" href="${escapeHtml(r.url)}" target="_blank" rel="noopener">
                        ${escapeHtml(truncate(displayUrl(r.url), 45))}
                    </a>
                </td>
                <td class="cell-naked">${escapeHtml(r.naked_url || "")}</td>
                <td class="cell-desc">${escapeHtml(truncate(r.description, 130))}</td>
                <td class="cell-page">${r.page_number || 1}</td>
            `;
            resultsBody.appendChild(tr);
        });

        resultsQuery.textContent = currentQuery;
        resultsCount.textContent = `${currentResults.length} results collected across ${loadedPages.size} page(s)`;
        showOnly(resultsSection);
    }

    /** Render pagination buttons. */
    function renderPagination(pages, hasNext) {
        paginationBtns.innerHTML = "";

        // Build a range: available_pages + possibly a next page
        const allPages = new Set(pages);
        if (hasNext) {
            const maxPage = Math.max(...pages, 0);
            allPages.add(maxPage + 1);
        }
        // Always ensure at least pages 1-5 or up to max
        const maxShown = Math.max(...allPages, 5);
        for (let i = 1; i <= Math.min(maxShown, 10); i++) {
            allPages.add(i);
        }

        const sorted = [...allPages].sort((a, b) => a - b);
        availablePages = sorted;

        sorted.forEach(p => {
            const btn = document.createElement("button");
            btn.className = "pagination__btn";
            btn.textContent = p;
            if (loadedPages.has(p)) {
                btn.classList.add("pagination__btn--loaded");
            }
            btn.addEventListener("click", () => loadPage(p));
            paginationBtns.appendChild(btn);
        });

        pagination.classList.remove("hidden");
    }

    /** Load a specific page and APPEND results. */
    async function loadPage(page) {
        if (loadedPages.has(page)) return; // already loaded

        loadingText.textContent = `Loading page ${page}…`;
        loadingSubtext.textContent = "Appending results to existing table.";
        loadingState.classList.remove("hidden");

        // Disable page buttons while loading
        paginationBtns.querySelectorAll("button").forEach(b => b.disabled = true);

        try {
            const resp = await fetch("/api/search", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    query: currentQuery,
                    num: parseInt(numSelect.value, 10),
                    page,
                }),
            });

            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || "Search failed");

            // APPEND new results
            loadedPages.add(page);
            currentResults = currentResults.concat(data.results);

            // Merge PAA (dict items — deduplicate by question text)
            if (data.people_also_ask && data.people_also_ask.length) {
                const existingQs = new Set(currentPAA.map(p => p.question));
                data.people_also_ask.forEach(item => {
                    if (!existingQs.has(item.question)) {
                        currentPAA.push(item);
                        existingQs.add(item.question);
                    }
                });
                renderPAA(currentPAA);
            }

            renderSingleRows(data.results, true);
            renderPagination(data.available_pages, data.has_next_page);
        } catch (err) {
            showError(err.message);
        } finally {
            loadingState.classList.add("hidden");
            paginationBtns.querySelectorAll("button").forEach(b => b.disabled = false);
        }
    }

    /** Initial search (page 1). */
    async function doSearch(query, num) {
        // Reset accumulated state
        currentQuery = query;
        currentResults = [];
        currentPAA = [];
        loadedPages = new Set();
        paaSection.classList.add("hidden");

        loadingText.textContent = "Scraping Google results…";
        loadingSubtext.textContent = "This may take 10-30 seconds while Chrome opens.";
        showOnly(loadingState);
        searchBtn.disabled = true;

        try {
            const resp = await fetch("/api/search", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ query, num, page: 1 }),
            });

            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || "Search failed");

            if (!data.results || data.results.length === 0) {
                showError("No results found for this query.");
                return;
            }

            loadedPages.add(1);
            currentResults = data.results;
            currentPAA = data.people_also_ask || [];

            renderSingleRows(data.results, false);
            renderPagination(data.available_pages || [1], data.has_next_page);
            renderPAA(currentPAA);
        } catch (err) {
            showError(err.message || "An unexpected error occurred.");
        } finally {
            searchBtn.disabled = false;
        }
    }

    /** Render People Also Ask items as accordion dropdowns. */
    function renderPAA(items) {
        paaList.innerHTML = "";
        if (!items || items.length === 0) {
            paaSection.classList.add("hidden");
            return;
        }
        items.forEach((item, i) => {
            const li = document.createElement("li");
            li.className = "paa__item";
            li.style.animationDelay = `${i * 0.06}s`;

            const sourceLink = item.source_url
                ? `<a class="paa__source" href="${escapeHtml(item.source_url)}" target="_blank" rel="noopener">
                     <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12">
                       <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                       <polyline points="15 3 21 3 21 9"/>
                       <line x1="10" y1="14" x2="21" y2="3"/>
                     </svg>
                     ${escapeHtml(item.source_title || item.source_url)}
                   </a>`
                : "";

            li.innerHTML = `
                <div class="paa__question" tabindex="0" role="button" aria-expanded="false">
                    <span class="paa__bullet">?</span>
                    <span class="paa__q-text">${escapeHtml(item.question)}</span>
                    <svg class="paa__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="6 9 12 15 18 9"/>
                    </svg>
                </div>
                <div class="paa__answer-wrap">
                    <div class="paa__answer-inner">
                        <p class="paa__answer">${escapeHtml(item.answer || "No answer available.")}</p>
                        ${sourceLink}
                    </div>
                </div>
            `;

            // Click handler for accordion toggle
            const questionEl = li.querySelector(".paa__question");
            questionEl.addEventListener("click", () => {
                const isOpen = li.classList.contains("paa__item--open");
                // Close all others
                paaList.querySelectorAll(".paa__item--open").forEach(other => {
                    other.classList.remove("paa__item--open");
                    other.querySelector(".paa__question").setAttribute("aria-expanded", "false");
                });
                if (!isOpen) {
                    li.classList.add("paa__item--open");
                    questionEl.setAttribute("aria-expanded", "true");
                }
            });

            // Keyboard a11y
            questionEl.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    questionEl.click();
                }
            });

            paaList.appendChild(li);
        });
        paaSection.classList.remove("hidden");
    }

    // ── Single mode events ──
    form.addEventListener("submit", (e) => {
        e.preventDefault();
        const query = input.value.trim();
        const num = parseInt(numSelect.value, 10);
        if (query) doSearch(query, num);
    });

    // ══════════════════════════════════════════════════════════
    //  BULK MODE
    // ══════════════════════════════════════════════════════════

    function renderBulkResults(results) {
        bulkBody.innerHTML = "";

        results.forEach((r, i) => {
            const tr = document.createElement("tr");
            tr.style.animationDelay = `${i * 0.02}s`;
            tr.innerHTML = `
                <td class="cell-keyword">${escapeHtml(r.keyword || "")}</td>
                <td>
                    <span class="pos-badge ${r.position <= 3 ? "pos-badge--top3" : ""}">${r.position}</span>
                </td>
                <td class="cell-title">${escapeHtml(truncate(r.title, 70))}</td>
                <td class="cell-naked">${escapeHtml(r.naked_url || "")}</td>
                <td class="cell-desc">${escapeHtml(truncate(r.description, 110))}</td>
                <td class="cell-page">${r.page_number || 1}</td>
            `;
            bulkBody.appendChild(tr);
        });

        bulkCount.textContent = `${results.length} results across ${new Set(results.map(r => r.keyword)).size} keyword(s)`;
        showOnly(bulkSection);
    }

    async function doBulkSearch() {
        const raw = bulkInput.value.trim();
        if (!raw) return;

        const keywords = raw.split("\n").map(k => k.trim()).filter(Boolean);
        if (keywords.length === 0) return;

        const num = parseInt(bulkNumSelect.value, 10);
        const pages = parseInt(bulkPagesSelect.value, 10);

        loadingText.textContent = `Searching ${keywords.length} keyword(s)…`;
        loadingSubtext.textContent = `Scraping ${pages} page(s) per keyword. This will take a while.`;
        showOnly(loadingState);
        bulkSearchBtn.disabled = true;

        try {
            const resp = await fetch("/api/bulk-search", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ keywords, num, pages }),
            });

            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || "Bulk search failed");

            bulkResults = data.results;
            bulkPAA = data.people_also_ask || {};
            renderBulkResults(bulkResults);
        } catch (err) {
            showError(err.message);
        } finally {
            bulkSearchBtn.disabled = false;
        }
    }

    bulkForm.addEventListener("submit", (e) => {
        e.preventDefault();
        doBulkSearch();
    });

    // ══════════════════════════════════════════════════════════
    //  EXPORT
    // ══════════════════════════════════════════════════════════

    async function doExport(results, format, mode) {
        if (!results.length) return;

        try {
            const resp = await fetch("/api/export", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ results, format, mode }),
            });

            if (!resp.ok) {
                const err = await resp.json();
                throw new Error(err.error || "Export failed");
            }

            const blob = await resp.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `serp_results.${format === "xlsx" ? "xlsx" : "csv"}`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        } catch (err) {
            showError(err.message);
        }
    }

    // Single mode exports
    btnCsv.addEventListener("click", () => doExport(currentResults, "csv", "single"));
    btnXlsx.addEventListener("click", () => doExport(currentResults, "xlsx", "single"));

    // Bulk mode exports
    bulkBtnCsv.addEventListener("click", () => doExport(bulkResults, "csv", "bulk"));
    bulkBtnXlsx.addEventListener("click", () => doExport(bulkResults, "xlsx", "bulk"));

    // ── PAA Export ──
    async function doExportPAA(format) {
        if (!currentPAA.length) return;
        const title = (paaTitle.textContent || "").trim() || "User Intent";
        try {
            const resp = await fetch("/api/export-paa", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ items: currentPAA, title, format }),
            });
            if (!resp.ok) {
                const err = await resp.json();
                throw new Error(err.error || "PAA export failed");
            }
            const blob = await resp.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `${title.toLowerCase().replace(/\s+/g, "_")}.${format === "xlsx" ? "xlsx" : "csv"}`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        } catch (err) {
            showError(err.message);
        }
    }

    paaBtnCsv.addEventListener("click", () => doExportPAA("csv"));
    paaBtnXlsx.addEventListener("click", () => doExportPAA("xlsx"));

    // Focus input on load
    input.focus();
})();
