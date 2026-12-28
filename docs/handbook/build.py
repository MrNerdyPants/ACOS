"""Builds the self-contained crew handbook from template.html: the HTML (images, fonts and the
scoring engine embedded) and its PDF, both in docs/ACOS-Docs/. The PDF needs Google Chrome.
Run: python docs/handbook/build.py"""
import base64, os, re, shutil, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
def data_uri(path, mime):
    with open(path, "rb") as f:
        return f"data:{mime};base64," + base64.b64encode(f.read()).decode()
html = open(os.path.join(HERE, "template.html"), encoding="utf-8").read()
def img(m):
    name = m.group(1)
    for ext, mime in ((".jpg", "image/jpeg"), (".png", "image/png")):
        p = os.path.join(HERE, "img", name + ext)
        if os.path.exists(p):
            return data_uri(p, mime)
    raise SystemExit(f"missing image {name}")
cache = {}
html = re.sub(r"\{\{img:([\w-]+)\}\}", lambda m: cache.setdefault(m.group(1), img(m)), html)
html = re.sub(r"\{\{font:([\w-]+)\}\}", lambda m: data_uri(os.path.join(ROOT, "shared", "fonts", m.group(1) + ".woff2"), "font/woff2"), html)
engine = open(os.path.join(ROOT, "shared", "engine.js"), encoding="utf-8").read()
assert "</script" not in engine
html = html.replace("/*{{engine}}*/", engine)
out = os.path.join(ROOT, "docs", "ACOS-Docs", "ASL-Cricket-Crew-Handbook.html")
open(out, "w", encoding="utf-8").write(html)
print(out, round(len(html) / 1024), "KB", "data URIs:", html.count("data:"))

# The PDF: the same page with ?print (print layout), printed by headless Chrome.
CHROMES = (r"C:\Program Files\Google\Chrome\Application\chrome.exe",
           r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
           "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
chrome = next((c for c in CHROMES if os.path.exists(c)), None)
chrome = chrome or next((shutil.which(n) for n in ("google-chrome", "chromium", "chromium-browser", "chrome") if shutil.which(n)), None)
if not chrome:
    sys.exit("Wrote the HTML. Google Chrome or Chromium is needed for the PDF.")
pdf = out[:-5] + ".pdf"
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    subprocess.run([chrome, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--virtual-time-budget=8000",
                    f"--user-data-dir={os.path.join(tmp, 'profile')}", f"--print-to-pdf={pdf}",
                    "file:///" + out.replace("\\", "/") + "?print"],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180)
print(pdf)
