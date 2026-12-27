import json
import sys
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import app


class CompactTest(unittest.TestCase):
    def test_height_sources(self):
        self.assertEqual(app.building_height({"height": "12.5 m"}), (12.5, "height"))
        self.assertEqual(app.building_height({"building:levels": "2"})[1], "floors")
        self.assertEqual(app.building_height({})[1], "guess")

    def test_building_is_in_metres_with_north_up(self):
        square = [{"lat": 50, "lon": 20}, {"lat": 50.001, "lon": 20}, {"lat": 50.001, "lon": 20.001}, {"lat": 50, "lon": 20}]
        raw = {"elements": [
            {"type": "way", "id": 1, "tags": {"building": "yes"}, "geometry": square},
            {"type": "area", "id": 2, "tags": {"admin_level": "8", "name": "Town"}},
            {"type": "area", "id": 3, "tags": {"admin_level": "4", "name": "State"}}]}
        region = app.compact(raw, 50, 20, 500)
        ring = region["buildings"][0]["ring"]
        self.assertEqual(len(ring), 3)
        self.assertAlmostEqual(ring[1][1], 111.2, delta=0.2)
        self.assertAlmostEqual(ring[2][0], 71.7, delta=0.2)
        self.assertEqual(region["place"], "Town")

    def test_area_limits(self):
        self.assertEqual(app.check_area({"lat": 1, "lon": 2, "radius": 99999})[2], 1000)
        with self.assertRaises(ValueError):
            app.check_area({"lat": 95, "lon": 0})


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = app.make_server(0)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def status(self, path, **options):
        try:
            with urllib.request.urlopen(urllib.request.Request(self.base + path, **options)) as answer:
                return answer.status, answer.read()
        except urllib.error.HTTPError as error:
            with error:
                return error.code, error.read()

    def test_demo_region_is_listed_and_served(self):
        self.assertIn("krakow-demo", [r["id"] for r in json.loads(self.status("/api/regions")[1])])
        region = json.loads(self.status("/api/region/krakow-demo")[1])
        self.assertGreater(len(region["buildings"]), 100)

    def test_files_outside_the_app_are_not_served(self):
        for path in ("/../app.py", "/%2e%2e/app.py", "/api/region/..%2f..%2fapp", "/api/region/nothing"):
            self.assertEqual(self.status(path)[0], 404, path)

    def test_other_hosts_and_form_posts_are_refused(self):
        self.assertEqual(self.status("/api/regions", headers={"Host": "evil.example"})[0], 403)
        self.assertEqual(self.status("/api/region", data=b"lat=1&lon=2")[0], 404)

    def test_bad_coordinates_give_an_error_message(self):
        answer = self.status("/api/region", data=b'{"lat": 200, "lon": 0}', headers={"Content-Type": "application/json"})
        self.assertEqual(answer[0], 400)
        self.assertIn("Latitude", json.loads(answer[1])["error"])


if __name__ == "__main__":
    unittest.main()
