# SERP & PAA Automation Tool

A powerful, local SEO tool for tracking Google Search Engine Results Pages (SERP) and extracting detailed "People Also Ask" (PAA) data with answers.

![UI Screenshot](https://via.placeholder.com/800x450.png?text=SERP+Tracker+UI)

## 🚀 Features

### 🔍 SERP Tracking
- **Real-time Scraping**: Uses a headless Chrome browser to fetch live Google results.
- **Rich Data**: Extracts title, URL, description, and position for top 100 results.
- **Pagination**: Navigate through multiple pages of results (append mode).
- **Bulk Search**: Queue multiple keywords and scrape them sequentially.

### 💡 User Intent (People Also Ask)
- **Deep FAQ Extraction**: Scrapes PAA questions, **full answers**, source URLs, and source titles.
- **Interactive UI**: Accordion-style dropdowns to view answers directly in the tool.
- **Smart Expansion**: Automatically clicks and expands PAA items on Google to capture hidden content.
- **Dedicated Export**: Export PAA data separately to CSV or Excel.

### ⚡ Performance & export
- **Headless Mode**: Runs silently in the background without opening visible browser windows.
- **Data Export**:
    - **CSV**: Lightweight, universal format.
    - **Excel (.xlsx)**: Formatted spreadsheets.
- **Modern UI**: Dark-themed, responsive dashboard with real-time status updates.

## 🛠️ Installation

### Prerequisites
- **Python 3.8+**
- **Google Chrome** (latest version)
- **UV** (recommended) or pip

### Setup
1.  **Clone/Download** the repository.
2.  **Install Dependencies**:
    ```bash
    uv pip install flask selenium pandas openpyxl webdriver-manager
    # OR
    pip install flask selenium pandas openpyxl webdriver-manager
    ```

## 🖥️ Usage

1.  **Start the Server**:
    ```bash
    python server.py
    ```
2.  **Open Dashboard**:
    Go to `http://127.0.0.1:5000` in your browser.
3.  **Search**:
    - Enter a keyword (e.g., "SEO tips") and click **Search**.
    - Watch real-time logs in the sidebar.
    - View results in the main table.
4.  **Explore PAA**:
    - Scroll down to the **User Intent** section.
    - Click any question to reveal the answer and source.
    - Use the **CSV/Excel** buttons in that section to export just the FAQs.

## 📂 Project Structure

- `server.py`: Flask backend & Selenium scraper logic.
- `templates/index.html`: Main dashboard UI.
- `static/style.css`: Neo-futurist styling.
- `static/app.js`: Frontend logic (fetch, DOM manipulation, exports).
- `logs/CHANGELOG.md`: Version history and updates.

## ⚙️ Configuration
- **Headless Mode**: Enabled by default in `server.py` (`--headless`). Remove this flag if you want to see the browser action.
- **Chrome Profile**: Uses a local profile in `./chrome-profile` to maintain session state (cookies, preferences).

## 📝 Changelog
See [logs/CHANGELOG.md](logs/CHANGELOG.md) for detailed version history.

---
*Built with Python, Flask, and Selenium.*
