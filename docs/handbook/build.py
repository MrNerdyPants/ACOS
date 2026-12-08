"""Builds the self-contained crew handbook (HTML) from template.html.
Run: python docs/handbook/build.py   (images, fonts and the scoring engine are embedded)"""
import base64, os, re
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
out = os.path.join(ROOT, "docs", "ASL-Cricket-Crew-Handbook.html")
open(out, "w", encoding="utf-8").write(html)
print(out, round(len(html) / 1024), "KB", "data URIs:", html.count("data:"))
