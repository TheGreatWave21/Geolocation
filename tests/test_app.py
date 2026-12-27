import io
import json
import sys
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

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


class SearchTest(unittest.TestCase):
    def test_only_the_text_is_sent_and_the_answer_is_shortened(self):
        found = [{"name": "Ascot Premium Hotel", "display_name": "x", "lat": "50.0617", "lon": "19.9473",
                  "address": {"road": "Radziwiłłowska", "city": "Kraków", "country": "Poland"}}]
        with mock.patch("urllib.request.urlopen", return_value=io.BytesIO(json.dumps(found).encode())) as opened:
            place = app.search_places("Ascot Premium Hotel", (50, 20))[0]
        self.assertEqual(place["detail"], "Radziwiłłowska, Kraków, Poland")
        self.assertIsNone(opened.call_args[0][0].data)
        self.assertIn("q=Ascot+Premium+Hotel", opened.call_args[0][0].full_url)


class NearbyTest(unittest.TestCase):
    ANSWER = {"elements": [
        {"type": "node", "lat": 50.0, "lon": 20.0, "tags": {"railway": "station", "name": "North"}},
        {"type": "way", "center": {"lat": 50.0002, "lon": 20.0002}, "tags": {"railway": "station", "name": "North"}},
        {"type": "node", "lat": 50.1, "lon": 20.0, "tags": {"railway": "halt", "name": "South"}},
        {"type": "node", "lat": 50.3, "lon": 20.0, "tags": {"railway": "station", "name": "Alone"}},
        {"type": "node", "lat": 50.003, "lon": 20.0, "tags": {"amenity": "fuel", "name": "Shell"}},
        {"type": "way", "center": {"lat": 50.1005, "lon": 20.0}, "tags": {"amenity": "fuel"}}]}

    def test_only_complete_groups_count_and_doubles_are_merged(self):
        places = app.nearby_places(self.ANSWER, ["fuel", "station"], 50.0, 20.0)
        self.assertEqual([p["name"] for p in places], ["South", "North"])
        self.assertEqual(places[0]["detail"], "petrol station, 60 m away")

    def test_one_kind_is_sorted_by_distance_from_the_spot(self):
        self.assertEqual([p["name"] for p in app.nearby_places(self.ANSWER, ["station"], 50.29, 20.0)], ["Alone", "South", "North"])

    def test_the_question_starts_with_the_rarest_kind(self):
        query = app.nearby_query(["church", "castle"], True, 50, 20, 40000)
        self.assertLess(query.index("historic=castle"), query.index("religion=christian"))
        self.assertIn("(around.river:400)->.first", query)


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

    def test_a_second_copy_cannot_take_the_same_port(self):
        with self.assertRaises(OSError):
            app.make_server(self.server.server_address[1])

    def test_ai_and_search_answers(self):
        self.assertIn(json.loads(self.status("/api/ai")[1])["state"], ("off", "loading", "ready", "failed"))
        self.assertEqual(self.status("/api/search?q=")[0], 400)
        self.assertEqual(self.status("/api/search?q=x&lat=a&lon=b")[0], 400)
        for bad in ('with=church', 'with=river&lat=50&lon=20', 'with=church&lat=x&lon=20', 'with="];out;&lat=50&lon=20'):
            self.assertEqual(self.status('/api/nearby?' + bad.replace('"', '%22'))[0], 400)
        # Web pages from elsewhere may send forms, but never image/jpeg without permission.
        self.assertEqual(self.status("/api/guess", data=b"x", headers={"Content-Type": "text/plain"})[0], 404)

    def test_bad_coordinates_give_an_error_message(self):
        answer = self.status("/api/region", data=b'{"lat": 200, "lon": 0}', headers={"Content-Type": "application/json"})
        self.assertEqual(answer[0], 400)
        self.assertIn("Latitude", json.loads(answer[1])["error"])


if __name__ == "__main__":
    unittest.main()
