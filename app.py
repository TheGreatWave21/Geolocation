"""Local server for the Geolocation app. Uses only Python's standard library.

    python app.py            start the app and open the browser
    python app.py --no-open  start without opening the browser

Internet is needed only to look up a name and to download a new map area. Photos are never sent.
"""
import argparse
import json
import math
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from ai import LocationAI

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
REGIONS = ROOT / "data" / "regions"
OVERPASS = ("https://overpass-api.de/api/interpreter",
            "https://overpass.kumi.systems/api/interpreter")
SEARCH = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "geolocation-app/0.2"
MAX_PHOTO = 12_000_000  # bytes
AI = LocationAI()
METRES_PER_FLOOR = 3.4
ROOF_EXTRA = 1.5
DEFAULT_FLOORS = 3
REGION_ID = re.compile(r"[a-z0-9-]{1,80}")


def local_scale(lat):
    """Metres per degree of longitude and latitude near `lat` (WGS84 series)."""
    p = math.radians(lat)
    lon_m = 111412.84 * math.cos(p) - 93.5 * math.cos(3 * p)
    lat_m = 111132.92 - 559.82 * math.cos(2 * p) + 1.175 * math.cos(4 * p)
    return lon_m, lat_m


def parse_number(text):
    match = re.match(r"\s*(\d+(?:\.\d+)?)", text or "")
    return float(match.group(1)) if match else None


def building_height(tags):
    """Return (height in metres, where the number came from)."""
    height = parse_number(tags.get("height"))
    if height:
        return height, "height"
    floors = parse_number(tags.get("building:levels"))
    if floors:
        return floors * METRES_PER_FLOOR + ROOF_EXTRA, "floors"
    return DEFAULT_FLOORS * METRES_PER_FLOOR + ROOF_EXTRA, "guess"


def compact(raw, lat, lon, radius):
    """Turn an Overpass answer into the small format the app uses (x = east, y = north, metres)."""
    lon_m, lat_m = local_scale(lat)

    def ring(points):
        return [[round((p["lon"] - lon) * lon_m, 2), round((p["lat"] - lat) * lat_m, 2)]
                for p in points if p]

    buildings, roads, areas = [], [], []
    for element in raw.get("elements", []):
        tags = element.get("tags", {})
        if element["type"] == "area":
            areas.append((parse_number(tags.get("admin_level")) or 0, tags.get("name", "")))
        elif "building" in tags:
            if element["type"] == "way":
                outlines = [element.get("geometry", [])]
            else:  # a relation can have several outer rings; inner courtyards are ignored
                outlines = [m.get("geometry", []) for m in element.get("members", [])
                            if m.get("role") == "outer"]
            height, source = building_height(tags)
            address = " ".join(filter(None, (tags.get("addr:street"), tags.get("addr:housenumber"))))
            for outline in outlines:
                points = ring(outline)
                if len(points) >= 4 and points[0] == points[-1]:
                    buildings.append({"id": element["id"], "name": tags.get("name", ""),
                                      "address": address, "h": round(height, 1),
                                      "hSource": source, "ring": points[:-1]})
        elif "highway" in tags and element.get("geometry"):
            roads.append({"name": tags.get("name", ""), "line": ring(element["geometry"])})
    return {"lat": lat, "lon": lon, "radius": radius,
            "place": max(areas)[1] if areas else "", "buildings": buildings, "roads": roads,
            "attribution": "Map data © OpenStreetMap contributors, ODbL"}


def download(lat, lon, radius):
    """Fetch one circular area from OpenStreetMap."""
    around = f"(around:{radius},{lat:.6f},{lon:.6f})"
    query = (f'[out:json][timeout:50];(way["building"]{around};relation["building"]{around};'
             f'way["highway"]["name"]{around};);out tags geom;'
             f'is_in({lat:.6f},{lon:.6f})->.a;'
             f'area.a["boundary"="administrative"]["admin_level"~"^[4-8]$"];out tags;')
    body = urllib.parse.urlencode({"data": query}).encode()
    problem = None
    for url in OVERPASS:
        request = urllib.request.Request(url, body, {"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(request, timeout=55) as answer:
                raw = json.load(answer)
            if raw.get("elements") or "remark" not in raw:
                return compact(raw, lat, lon, radius)
            problem = raw["remark"]
        except (urllib.error.URLError, TimeoutError, ValueError) as error:
            problem = error
    raise ConnectionError(f"The map servers did not answer ({problem}).")


def search_places(text, near=None):
    """Look up a name such as "Ascot Premium Hotel". Only this text is sent, never the photo."""
    query = {"q": text, "format": "jsonv2", "limit": 8, "accept-language": "en", "addressdetails": 1}
    if near:  # prefer results within about 100 km
        lat, lon = near
        query["viewbox"] = f"{lon - 1.4},{lat + 1},{lon + 1.4},{lat - 1}"
    request = urllib.request.Request(f"{SEARCH}?{urllib.parse.urlencode(query)}", headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(request, timeout=12) as answer:
            found = json.load(answer)
    except (urllib.error.URLError, TimeoutError, ValueError) as error:
        raise ConnectionError(f"The name search did not answer ({error}).") from error
    places = []
    for item in found:
        address = item.get("address", {})
        town = next((address[k] for k in ("city", "town", "village", "municipality", "county") if k in address), "")
        name = item.get("name") or item["display_name"].split(",")[0]
        street = address.get("road", "")
        detail = [part for part in (street, town, address.get("country", "")) if part and part != name]
        places.append({"name": name, "detail": ", ".join(detail), "lat": float(item["lat"]), "lon": float(item["lon"])})
    return places


def check_area(data):
    """Validate a download request from the browser."""
    lat, lon = float(data["lat"]), float(data["lon"])
    radius = int(data.get("radius", 500))
    if not (-85 <= lat <= 85 and -180 <= lon <= 180):
        raise ValueError("Latitude must be between -85 and 85, longitude between -180 and 180.")
    return lat, lon, min(max(radius, 100), 1000)


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, *args):
        pass

    def reply(self, status, data):
        body = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def from_this_computer(self):
        """Reject other websites that try to talk to this server through the browser."""
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        return host in ("127.0.0.1", "localhost")

    def do_GET(self):
        if not self.from_this_computer():
            return self.reply(403, {"error": "Open the app on this computer."})
        path = self.path.split("?")[0]
        if path == "/api/regions":
            regions = []
            for file in sorted(REGIONS.glob("*.json")):
                region = json.loads(file.read_text(encoding="utf-8"))
                regions.append({"id": file.stem, **{k: region[k] for k in ("place", "lat", "lon", "radius")}})
            return self.reply(200, regions)
        if path.startswith("/api/region/"):
            name = path.rsplit("/", 1)[1]
            file = REGIONS / f"{name}.json"
            if not REGION_ID.fullmatch(name) or not file.is_file():
                return self.reply(404, {"error": "This map area is not saved."})
            return self.reply(200, json.loads(file.read_text(encoding="utf-8")))
        if path == "/api/ai":
            return self.reply(200, {"state": AI.state, "problem": AI.problem})
        if path == "/api/search":
            return self.search()
        return super().do_GET()

    def search(self):
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        text = query.get("q", [""])[0].strip()[:200]
        if not text:
            return self.reply(400, {"error": "Enter a name first."})
        try:
            near = (float(query["lat"][0]), float(query["lon"][0])) if "lat" in query and "lon" in query else None
            return self.reply(200, search_places(text, near))
        except ValueError:
            return self.reply(400, {"error": "The position is not a number."})
        except ConnectionError as error:
            return self.reply(502, {"error": f"{error} Check the internet connection and try again."})

    def guess(self):
        size = int(self.headers.get("Content-Length", 0))
        if not 0 < size <= MAX_PHOTO:
            return self.reply(413, {"error": "The photo is too large."})
        try:
            return self.reply(200, AI.guess(self.rfile.read(size)))
        except RuntimeError as error:
            return self.reply(503, {"error": str(error)})
        except ValueError as error:
            return self.reply(400, {"error": str(error)})

    def do_POST(self):
        kind = self.headers.get("Content-Type") or ""
        # Other websites cannot send image/jpeg here: the browser asks first, and this server never agrees.
        if self.path == "/api/guess" and kind == "image/jpeg" and self.from_this_computer():
            return self.guess()
        is_json = (self.headers.get("Content-Type") or "").startswith("application/json")
        if self.path != "/api/region" or not is_json or not self.from_this_computer():
            return self.reply(404, {"error": "Unknown request."})
        try:
            size = min(int(self.headers.get("Content-Length", 0)), 10_000)
            lat, lon, radius = check_area(json.loads(self.rfile.read(size)))
            region = download(lat, lon, radius)
        except ConnectionError as error:
            return self.reply(502, {"error": f"{error} Check the internet connection and try again."})
        except (KeyError, TypeError, ValueError) as error:
            return self.reply(400, {"error": str(error)})
        if not region["buildings"]:
            return self.reply(422, {"error": "OpenStreetMap has no buildings here. Try another point."})
        name = f"{lat:.4f}-{lon:.4f}-{radius}".replace(".", "").replace("--", "-w").lstrip("-")
        name = ("s" if lat < 0 else "n") + name
        REGIONS.mkdir(parents=True, exist_ok=True)
        (REGIONS / f"{name}.json").write_text(
            json.dumps(region, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        return self.reply(200, {"id": name, **region})


class Server(ThreadingHTTPServer):
    # On Windows, "reuse" would let two running copies share one port and answer in turns.
    allow_reuse_address = sys.platform != "win32"


def make_server(port):
    return Server(("127.0.0.1", port), partial(Handler, directory=str(WEB)))


def main():
    parser = argparse.ArgumentParser(description="Geolocation app")
    parser.add_argument("--port", type=int, default=8710)
    parser.add_argument("--no-open", action="store_true", help="do not open the browser")
    options = parser.parse_args()
    server = make_server(options.port)
    AI.start()
    address = f"http://127.0.0.1:{options.port}/"
    print(f"Geolocation is running at {address}  (Ctrl+C stops it)")
    if not options.no_open:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
