"""Builds the Abacus-styled ACOS documents (PDF) from docs/source/.

    python docs/build.py            all documents
    python docs/build.py brd        only the ones whose source name contains "brd"

Each source is an HTML page that uses docs/source/style.css. The Abacus logo and the fonts are
embedded, then Google Chrome (or Chromium) prints it to A4 PDF. Edit the files in docs/source/,
never the PDFs. The crew handbook has its own builder: docs/handbook/build.py.
"""
import base64, os, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(HERE, "source")
DOCS = [
    # Everything goes in the pack shared with QA and management: docs/ACOS-Docs/.
    ("product-overview.html", "ACOS-Docs/product/ACOS-Product-Overview.pdf"),
    ("release-notes.html", "ACOS-Docs/product/ACOS-Release-Notes-v1.0.2.pdf"),  # earlier versions' PDFs stay as released
    ("brd.html", "ACOS-Docs/requirements/ACOS-BRD.pdf"),
    ("use-cases.html", "ACOS-Docs/requirements/ACOS-Use-Cases.pdf"),
    ("qa-test-plan.html", "ACOS-Docs/qa/ACOS-QA-Test-Plan.pdf"),
]


def data_uri(path, mime):
    with open(path, "rb") as f:
        return f"data:{mime};base64," + base64.b64encode(f.read()).decode()


def find_chrome():
    for c in (r"C:\Program Files\Google\Chrome\Application\chrome.exe",
              r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
              "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"):
        if os.path.exists(c):
            return c
    for name in ("google-chrome", "chromium", "chromium-browser", "chrome"):
        if shutil.which(name):
            return shutil.which(name)
    sys.exit("Google Chrome or Chromium is needed to print the PDFs.")


css = open(os.path.join(SRC, "style.css"), encoding="utf-8").read()
for font in ("BarlowCondensed-600", "BarlowCondensed-700", "BarlowCondensed-800", "SourceSans3"):
    css = css.replace("{{font:%s}}" % font, data_uri(os.path.join(ROOT, "shared", "fonts", font + ".woff2"), "font/woff2"))
logo = data_uri(os.path.join(HERE, "handbook", "img", "abacus-logo.png"), "image/png")

chrome = find_chrome()
only = sys.argv[1] if len(sys.argv) > 1 else ""
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:  # Chrome may still hold a file on Windows
    for src, out in DOCS:
        if only and only not in src:
            continue
        html = open(os.path.join(SRC, src), encoding="utf-8").read().replace("{{css}}", css).replace("{{logo}}", logo)
        assert "{{" not in html, f"unfilled placeholder in {src}"
        page = os.path.join(tmp, src)
        open(page, "w", encoding="utf-8").write(html)
        pdf = os.path.join(HERE, out)
        os.makedirs(os.path.dirname(pdf), exist_ok=True)
        subprocess.run([chrome, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--virtual-time-budget=8000",
                        f"--user-data-dir={os.path.join(tmp, 'profile')}", f"--print-to-pdf={pdf}", "file:///" + page.replace("\\", "/")],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180)
        print("wrote docs/" + out)
