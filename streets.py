"""Street pictures around a point, and the search for the ones that look like the user's photo.

The pictures come from Panoramax, a free street-picture project. Its servers allow only a limited number of
downloads, so every server gets its own slow queue, and the search works with whatever arrived in time.
Only the map area is sent to Panoramax. The user's photo stays on this computer: the AI compares it here.
"""
import collections
import json
import math
import queue
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

API = "https://api.panoramax.xyz/api/search"
AGENT = "geolocation-app/0.2"
MOST = 200            # pictures per search
TIME = 75             # seconds for downloading
PAUSE = 0.35          # seconds between two downloads from one server
PATIENCE = 12         # seconds to wait when a server says "too many requests"
LARGEST = 6_000_000   # bytes
PICTURE_ID = re.compile(r"[0-9a-f-]{36}")


def metres(a, b):
    """Distance between two pictures (dictionaries with lat and lon)."""
    return math.hypot((a["lat"] - b["lat"]) * 111_200,
                      (a["lon"] - b["lon"]) * 111_200 * math.cos(math.radians(a["lat"])))


def read_pictures(answer):
    """Keep what we need from a Panoramax answer and drop incomplete entries."""
    pictures = []
    for item in answer.get("features", []):
        try:
            facts, (lon, lat) = item["properties"], item["geometry"]["coordinates"][:2]
            url = item["assets"]["sd"]["href"]
            if not PICTURE_ID.fullmatch(item["id"]) or urllib.parse.urlsplit(url).scheme != "https":
                continue
            fov = (facts.get("pers:interior_orientation") or {}).get("field_of_view")
            pictures.append({"id": item["id"], "lat": float(lat), "lon": float(lon), "url": url,
                             "round": fov == 360, "heading": facts.get("view:azimuth"), "taken": (facts.get("datetime") or "")[:10],
                             "by": str(facts.get("geovisio:producer") or "unknown")[:60],
                             "license": str(facts.get("license") or "")[:40]})
        except (KeyError, TypeError, ValueError):
            continue
    return pictures


def spread_out(pictures, most):
    """Choose pictures that cover the area evenly, best coverage first, so that stopping early does little harm.

    Always takes the picture that is farthest from all chosen ones. Round pictures count as a little farther,
    because one of them shows every direction.
    """
    left, chosen = list(pictures), []
    gap = [math.inf] * len(left)
    while left and len(chosen) < most:
        i = max(range(len(left)), key=lambda k: gap[k] + (8 if left[k]["round"] else 0))
        if gap[i] < 6:
            break
        new = left.pop(i)
        gap.pop(i)
        chosen.append(new)
        gap = [min(old, metres(new, other)) for old, other in zip(gap, left)]
    return chosen


def fetch(url, limit, timeout=20):
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(request, timeout=timeout) as answer:
        data = answer.read(limit + 1)
    if len(data) > limit:
        raise ValueError("too large")
    return data


def find_pictures(lat, lon, radius):
    """Ask in four parts, because one answer holds at most 1,000 pictures and those may all lie in one street."""
    dy = radius / 111_200
    dx = dy / math.cos(math.radians(lat))

    def ask(corner):
        west, south = corner
        box = f"{west:.5f},{south:.5f},{west + dx:.5f},{south + dy:.5f}"
        try:
            return read_pictures(json.loads(fetch(f"{API}?bbox={box}&limit=1000", 40_000_000, 30)))
        except (OSError, ValueError):
            return None

    with ThreadPoolExecutor(4) as pool:
        answers = list(pool.map(ask, ((lon - dx, lat - dy), (lon, lat - dy), (lon - dx, lat), (lon, lat))))
    if not any(answer is not None for answer in answers):
        raise ConnectionError("The street pictures could not be reached. Check the internet connection.")
    return list({p["id"]: p for answer in answers for p in answer or []}.values())


class StreetSearch:
    """One search at a time. The page asks for `status()` while it runs."""

    def __init__(self, ai):
        self.ai = ai
        self.kept = collections.OrderedDict()  # pictures of the last searches, so that repeating is quick
        self.turn = threading.Lock()
        self.job = None

    def start(self, photo, lat, lon, radius=500):
        job = {"id": time.monotonic_ns(), "state": "looking", "total": 0, "done": 0, "spots": [], "results": [], "problem": ""}
        self.job = job  # an older search notices this and stops
        threading.Thread(target=self._run, args=(job, photo, lat, lon, radius), daemon=True).start()
        return job["id"]

    def status(self):
        return self.job or {"id": 0, "state": "none"}

    def _run(self, job, photo, lat, lon, radius):
        try:
            pictures = spread_out(find_pictures(lat, lon, radius), MOST)
            job.update(total=len(pictures), spots=[[p["lat"], p["lon"]] for p in pictures])
            if not pictures:
                job["state"] = "empty"
                return
            job["state"] = "loading"
            loaded = queue.SimpleQueue()  # the AI compares the first pictures while the rest is still on its way
            loader = threading.Thread(target=self._load, args=(job, pictures, loaded), daemon=True)
            loader.start()
            results = []
            while self.job is job:
                last = not loader.is_alive()
                if last:
                    job["state"] = "comparing"
                batch = [loaded.get() for _ in range(min(loaded.qsize(), 16))]
                if batch:
                    results += self.ai.compare(photo, [({k: p[k] for k in p if k != "url"}, data) for p, data in batch])
                    results = sorted(results, key=lambda r: r["score"], reverse=True)[:40]
                elif last:
                    break
                else:
                    time.sleep(0.2)
            if self.job is not job:
                return
            if not job["done"]:
                raise ConnectionError("The picture servers did not answer. Try again in a few minutes.")
            job.update(results=results, state="ready")
        except Exception as error:  # shown to the user instead of ending silently
            job.update(state="failed", problem=str(error) or type(error).__name__)

    def _load(self, job, pictures, loaded):
        """Download with one queue per server until everything is there or the time is up."""
        end, waiting = time.monotonic() + TIME, collections.defaultdict(queue.SimpleQueue)
        for picture in pictures:
            if picture["id"] in self.kept:
                loaded.put((picture, self.kept[picture["id"]]))
                job["done"] += 1
            else:
                waiting[urllib.parse.urlsplit(picture["url"]).netloc].put(picture)

        def work(line):
            while time.monotonic() < end and self.job is job:
                try:
                    picture = line.get_nowait()
                except queue.Empty:
                    return
                try:
                    data = fetch(picture["url"], LARGEST)
                except urllib.error.HTTPError as error:
                    if error.code == 429:
                        line.put(picture)
                        time.sleep(PATIENCE)
                    continue
                except (OSError, ValueError):
                    continue
                with self.turn:
                    loaded.put((picture, data))
                    job["done"] += 1
                    self.kept[picture["id"]] = data
                    while len(self.kept) > 2 * MOST:
                        self.kept.popitem(last=False)
                time.sleep(PAUSE)

        threads = [threading.Thread(target=work, args=(line,), daemon=True) for line in waiting.values() for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(max(0, end + 5 - time.monotonic()))
