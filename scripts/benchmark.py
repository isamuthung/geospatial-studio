"""Time the layer endpoints the map and Sheets use, through the web server.

    python scripts/benchmark.py --county "Los Angeles" --layers LAY-EN001,LAY-E001

Creates a project named "Benchmark ..." and deletes it when finished.
"""
import argparse, gzip, http.cookiejar, json, statistics, time, urllib.error, urllib.request

p = argparse.ArgumentParser()
p.add_argument("--web", default="http://127.0.0.1:3400")
p.add_argument("--county", default="Los Angeles")
p.add_argument("--layers", default="LAY-EN001")
p.add_argument("--runs", type=int, default=3)
a = p.parse_args()


class LocalPolicy(http.cookiejar.DefaultCookiePolicy):
    """Browsers send secure cookies to localhost over http. urllib does not."""

    def return_ok_secure(self, cookie, request):
        return True


jar = http.cookiejar.CookieJar(LocalPolicy())
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(method, path, body=None, headers=None):
    req = urllib.request.Request(a.web + path, method=method, headers={
        "Content-Type": "application/json", "Accept-Encoding": "gzip", **(headers or {})},
        data=None if body is None else json.dumps(body).encode())
    t = time.perf_counter()
    try:
        r = opener.open(req, timeout=120)
    except urllib.error.HTTPError as e:
        r = e
    raw = r.read()
    ms = (time.perf_counter() - t) * 1000
    data = gzip.decompress(raw) if r.headers.get("Content-Encoding") == "gzip" else raw
    return r.status, ms, len(raw), data, r.headers


s, _, _, d, _ = call("GET", "/api/catalog/sources")
rows = json.loads(d)
rows = rows if isinstance(rows, list) else rows.get("sources") or rows.get("items") or []
ids = [r["id"] for want in a.layers.split(",") for r in rows if r.get("layerId") == want]
s, ms, _, d, _ = call("POST", "/api/projects/onboard", {
    "name": f"Benchmark {int(time.time())}", "boundary": {"type": "county", "countyName": a.county}, "selectedSourceIds": ids})
if s >= 400:
    raise SystemExit(f"create failed {s} {d[:300]}")
pid = json.loads(d)["id"]
layers = json.loads(d)["layers"]
print(f"create project           {ms:8.0f} ms")
try:
    for l in layers:
        s, ms, *_ , d, _h = call("POST", f"/api/projects/{pid}/layers/clip", {"layerIds": [l["id"]]})
        n = (json.loads(d).get("layers") or [{}])[0]
        print(f"\n{l.get('display_title') or l.get('displayTitle')}\n  clip {ms:8.0f} ms  status {s}  features {n.get('feature_count', n.get('featureCount'))}")
        for name, path in [("map (display)", "geojson"), ("map (overview)", "geojson?lod=overview"), ("export", "geojson?lod=export"), ("table 1000", "attributes?limit=1000"), ("table 20000", "attributes?limit=20000")]:
            u = f"/api/projects/{pid}/layers/{l['id']}/{path}"
            got = [call("GET", u) for _ in range(a.runs)]
            tag = got[-1][4].get("ETag")
            again = call("GET", u, headers={"If-None-Match": tag}) if tag else None
            print(f"  {name:15} first {got[0][1]:7.0f}  later {statistics.median(g[1] for g in got[1:]):7.0f} ms  sent {got[0][2]/1e6:6.2f} MB  raw {len(got[0][3])/1e6:6.2f} MB  status {got[0][0]}" + (f"  recheck {again[1]:.0f} ms ({again[0]})" if again else ""))
finally:
    print("\ndelete", call("DELETE", f"/api/projects/{pid}")[0])
