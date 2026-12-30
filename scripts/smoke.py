"""Check that a running install answers and has its demo project.

    python scripts/smoke.py [--web http://127.0.0.1:3400] [--password ...]
"""
import argparse, base64, gzip, json, sys, urllib.error, urllib.request

p = argparse.ArgumentParser()
p.add_argument("--web", default="http://127.0.0.1:3400")
p.add_argument("--password", default="", help="APP_PASSWORD, when one is set")
args = p.parse_args()
web = args.web.rstrip("/")
login = {}
if args.password:
    login["Authorization"] = "Basic " + base64.b64encode(f"me:{args.password}".encode()).decode()
failed = 0


def fetch(path, headers=None, method="GET"):
    request = urllib.request.Request(web + path, headers={**login, **(headers or {})}, method=method)
    try:
        with urllib.request.urlopen(request, timeout=60) as r:
            data = r.read()
            # Unpack once, as a browser does.
            if r.headers.get("Content-Encoding") == "gzip":
                data = gzip.decompress(data)
            return r.status, data
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def check(label, ok, detail=""):
    global failed
    failed += not ok
    print("ok  " if ok else "FAIL", label, detail)


status, _ = fetch("/home")
check("home page opens", status == 200, status)

status, body = fetch("/api/catalog/sources")
sources = json.loads(body) if status == 200 else []
sources = sources if isinstance(sources, list) else sources.get("sources", [])
check("five bundled data sources", len(sources) == 5, len(sources))

status, body = fetch("/api/projects")
projects = json.loads(body) if status == 200 else []
projects = projects if isinstance(projects, list) else projects.get("projects", [])
check("one demo project", len(projects) == 1, [x.get("name") for x in projects])

if projects:
    _, body = fetch(f"/api/projects/{projects[0]['id']}")
    layers = json.loads(body).get("layers") or []
    check("three demo layers", len(layers) == 3, [x.get("display_title") for x in layers])
    for layer in layers:
        status, body = fetch(
            f"/api/projects/{projects[0]['id']}/layers/{layer['id']}/attributes?limit=1"
        )
        rows = json.loads(body).get("totalFeatures") if status == 200 else None
        check(f"  {layer.get('display_title')} has rows", bool(rows), rows)
        status, body = fetch(
            f"/api/projects/{projects[0]['id']}/layers/{layer['id']}/geojson",
            {"Accept-Encoding": "gzip"},
        )
        try:
            shapes = len(json.loads(body)["features"])
        except (ValueError, KeyError):
            shapes = "unreadable"
        check(f"  {layer.get('display_title')} can be drawn", shapes == rows, shapes)

status, _ = fetch("/home", {"Host": "example.com"})
check("an unknown address is refused", status == 421, status)
status, _ = fetch("/api/projects", {"Origin": "https://example.com"}, "POST")
check("another web site cannot make changes", status == 403, status)

sys.exit(1 if failed else 0)
