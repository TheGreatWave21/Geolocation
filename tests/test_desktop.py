import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import desktop

GOOD = "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=50.061195,19.947337&heading=352"


class StreetViewTest(unittest.TestCase):
    def setUp(self):
        self.webview = mock.MagicMock()
        self.webview.screens = [mock.Mock(width=1600, height=1000)]
        patch = mock.patch.dict(sys.modules, webview=self.webview)
        patch.start()
        self.addCleanup(patch.stop)

    def test_only_street_view_links_open(self):
        for bad in ("https://example.com/", "file:///C:/", "https://www.google.com.evil.example/maps/@?api=1&map_action=pano&", None):
            self.assertFalse(desktop.StreetView().street_view(bad))
        self.webview.create_window.assert_not_called()

    def test_the_window_is_used_again(self):
        street = desktop.StreetView()
        self.assertTrue(street.street_view(GOOD) and street.street_view(GOOD))
        self.webview.create_window.assert_called_once()
        street._forget()  # the user closed it
        street.street_view(GOOD)
        self.assertEqual(self.webview.create_window.call_count, 2)
