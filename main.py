from pathlib import Path
from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

options = Options()

profile_dir = Path(r"D:\program\SERP automation\chrome-profile")
profile_dir.mkdir(parents=True, exist_ok=True)

options.add_argument(f"--user-data-dir={profile_dir}")
options.add_argument("--profile-directory=Default")
options.add_argument("--start-maximized")
options.add_argument("--disable-blink-features=AutomationControlled")

driver = webdriver.Chrome(options=options)
driver.get("https://www.google.com/search?q=drivefuture aeo")

WebDriverWait(driver, 10).until(
    EC.presence_of_element_located((By.CSS_SELECTOR, "div#search"))
)

results = driver.find_elements(By.CSS_SELECTOR, "div#search div.MjjYud")

SERPs = []
for pos, block in enumerate(results, 1):
    # Title (h3)
    h3 = block.find_elements(By.CSS_SELECTOR, "h3")
    title = h3[0].text.strip() if h3 else ""

    # URL (real link is href on <a>, cite is display-only)
    a = block.find_elements(By.CSS_SELECTOR, "a:has(h3)")
    url = a[0].get_attribute("href") if a else ""

    # Description/snippet
    desc_el = block.find_elements(By.CSS_SELECTOR, "div.VwiC3b")
    description = desc_el[0].text.strip() if desc_el else ""

    # keep only “real” results that have a title
    if title:
        SERPs.append({"position": pos, "title": title, "url": url, "description": description})


driver.quit()
