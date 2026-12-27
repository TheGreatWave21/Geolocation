import io
import sys
import time
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import streets


def item(n, lon=4.83, lat=45.76, fov=360, url="https://pictures.example/{}.jpg"):
    return {"id": f"00000000-0000-0000-0000-{n:012d}", "geometry": {"coordinates": [lon, lat]}, "assets": {"sd": {"href": url.format(n)}},
            "properties": {"datetime": "2024-05-06T10:00:00Z", "view:azimuth": 90, "geovisio:producer": "someone", "license": "CC-BY-SA-4.0",
                           "pers:interior_orientation": {"field_of_view": fov}}}


class Compare:
    def compare(self, photo, pictures):
        return [{**facts, "score": 1} for facts, data in pictures]


def finished(search):
    for _ in range(200):
        if search.status()["state"] in ("ready", "empty", "failed"):
            return search.status()
        time.sleep(0.02)
    raise AssertionError(search.status())


class StreetsTest(unittest.TestCase):
    def test_damaged_and_unsafe_entries_are_dropped(self):
        odd = [item(1), {}, {**item(2), "id": "../../x"}, item(3, url="file:///C:/{}"), {**item(4), "geometry": None}]
        self.assertEqual([p["id"][-1] for p in streets.read_pictures({"features": odd})], ["1"])

    def test_the_choice_covers_the_whole_area(self):
        crowd = [item(n, lon=4.83 + n * 1e-6) for n in range(50)]  # 50 pictures at one spot
        far = [item(100 + n, lon=4.83 + n * 1e-3) for n in range(1, 5)]
        chosen = streets.spread_out(streets.read_pictures({"features": crowd + far}), 5)
        self.assertEqual(sum(p["id"][-3:] in ("101", "102", "103", "104") for p in chosen), 4)
        self.assertLessEqual(len(streets.spread_out(streets.read_pictures({"features": crowd}), 20)), 2)

    def test_a_search_waits_when_the_server_is_busy_and_remembers_pictures(self):
        calls = []

        def fetch(url, limit, timeout=20):
            calls.append(url)
            if url.endswith("2.jpg") and calls.count(url) == 1:
                raise urllib.error.HTTPError(url, 429, "slow down", {}, io.BytesIO())
            if url.endswith("3.jpg"):
                raise urllib.error.HTTPError(url, 404, "gone", {}, io.BytesIO())
            return b"jpeg"

        found = streets.read_pictures({"features": [item(n, lon=4.83 + n * 1e-3) for n in (1, 2, 3)]})
        search = streets.StreetSearch(Compare())
        with mock.patch.multiple(streets, fetch=fetch, find_pictures=lambda *a: found, PATIENCE=0.05, PAUSE=0):
            search.start(b"photo", 45.76, 4.83)
            job = finished(search)
            self.assertEqual((job["state"], sorted(r["id"][-1] for r in job["results"])), ("ready", ["1", "2"]))
            before = len(calls)
            search.start(b"photo", 45.76, 4.83)
            finished(search)
            self.assertTrue(all(url.endswith("3.jpg") for url in calls[before:]), "saved pictures were loaded again")

    def test_empty_places_and_failures_are_reported(self):
        search = streets.StreetSearch(Compare())
        with mock.patch.object(streets, "find_pictures", return_value=[]):
            search.start(b"", 0, 0)
            self.assertEqual(finished(search)["state"], "empty")
        with mock.patch.object(streets, "find_pictures", side_effect=ConnectionError("no internet")):
            search.start(b"", 0, 0)
            self.assertEqual(finished(search)["problem"], "no internet")


if __name__ == "__main__":
    unittest.main()
