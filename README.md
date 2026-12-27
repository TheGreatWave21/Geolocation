<p align="center"><img src="docs/banner.svg" alt="Geolocation: drop in a photo, find out where it was taken" width="100%"></p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-2fe3d3?style=flat-square&labelColor=000" alt="MIT License">
  <img src="https://img.shields.io/badge/python-3.10%2B-f5f5f3?style=flat-square&labelColor=000" alt="Python 3.10 or newer">
  <img src="https://img.shields.io/badge/app-Windows-f5f5f3?style=flat-square&labelColor=000" alt="Windows app">
  <img src="https://img.shields.io/badge/AI-runs%20locally-f5f5f3?style=flat-square&labelColor=000" alt="The AI runs locally">
</p>

Geolocation narrows a photo down from the whole Earth to a street. Then it lays a 3D map over the photo, so that you can check the place with your own eyes. When the model fits, you lock it and fly through your photo in 3D.

<p align="center"><img src="docs/flight.webp" alt="A street photo from Kraków unfolds onto a 3D map while the view flies back from the camera" width="100%"></p>

## How it works

| 1. Look and answer | 2. Narrow it down |
|---|---|
| <img src="docs/questions.jpg" alt="A large photo with inspection tools, a question and a small globe"> | <img src="docs/area.jpg" alt="A globe with a shaded search area and a list of likely countries"> |
| Inspect the photo with 13 tools while you answer a few easy questions. | An AI on your computer shades the area where the photo was probably taken and says how large it is. |
| **3. Fit the map** | **4. Lock and fly** |
| <img src="docs/adjust.jpg" alt="Building outlines over the photo"> | <img src="docs/locked.jpg" alt="The photo projected onto a 3D model of the street, with the camera position marked"> |
| Mark a few building corners. The app calculates where the camera stood, where it looked and how far it was zoomed in. | The photo unfolds onto the buildings, and you can fly around the place where the camera stood. |

More ways to find the spot:

- **Sun and shadow:** measure a shadow, and the time of the photo limits where on Earth it can be.
- **Surroundings:** find places where a station, a church and a petrol station lie close together.
- **Street comparison:** compare the photo with free street pictures of the area.
- **Street View:** open Google Street View at the camera's place, looking the same way.

## Quick start

You need Windows, Python 3.10 or newer and about 6.5 GB of free space, almost all of it for the AI.

```
git clone https://github.com/TheGreatWave21/Geolocation.git
cd Geolocation
python install.py
```

Then open **Geolocation** from the Start menu. To keep it on the taskbar, right-click its icon while it runs and choose **Pin to taskbar**.

- **Without the AI:** `python install.py --no-ai`. The questions, the name search and the 3D fitting still work.
- **Without installing anything:** `python app.py` runs the app in the browser.
- **Try the demo:** while the app runs, open `http://127.0.0.1:8710/?demo`, press **G** to fit and **Space** to lock.

## Privacy

The photo never leaves the computer. The name search sends only the typed text and a rough area to OpenStreetMap's Nominatim service. The surroundings search sends only the chosen spot and the kinds of places to the Overpass service. The street comparison sends only the map area to Panoramax; the AI compares the pictures on this computer. Street View sends the position to Google.

## How far to trust the result

It suggests, you check. These numbers come from our own small tests:

| Step | Result |
|---|---|
| Shaded area (80%) | contained the right place for 12 of 14 photos, typical size 765,000 km² |
| Wider area (95%) | contained it for 14 of 14 photos, typical size 2.1 million km² |
| Street comparison | right spot first for 14 of 33 photos, among the six suggestions for 25 of 33 |
| Fit in the Kraków demo | one bad pin could shift the camera by 16 m |

<details>
<summary><b>All limits and test conditions</b></summary>

- **px error** shows how far the model is from your pins. A small value alone proves little, because four pins can always be fitted closely.
- **A bad pin could shift it ... m** leaves out each pin in turn and solves again. This is the better sign of a reliable position.
- The ground is assumed to be flat. Building heights come from OpenStreetMap, often only from the number of floors.
- After the lock, cars, trees and people are smeared over the road and walls, because the map does not contain them.
- The AI finds a region, not a street. The shaded area holds 80% of the chance. In a test with 14 new photos it contained the right place 12 times, and its typical size was 765,000 km², about twice Germany. The wider area (95%) contained it all 14 times, but was typically 2.1 million km². Answering the questions made the typical area about 19% smaller, but one answer pushed the right place out (11 of 14 left inside).
- The street comparison suggests, it does not prove. In a test with 33 photos from six towns, each with a street picture by somebody else less than 25 m away, the right spot came first for 14 and was among the six suggestions for 25. A wrong town gets similar scores, so the score is not shown. Panoramax covers mainly France and its neighbours; many places have no pictures at all.
- The shadow measurement needs flat ground, an upright object, a camera clock that showed local time and a photo that was not cropped. It has been tested with a computer-drawn scene, not yet with a real photo.

</details>

## Guide

<details>
<summary><b>Step by step with your own photo</b></summary>

1. Open a photo (JPEG, PNG or WebP). If it contains a GPS position, the app offers to go there. The photo opens large, with the photo tools below it (see further down).
2. Answer up to six questions about what you see, then mark what else is around, such as a train station or a church. **N** means "not sure". The globe fades the places that no longer fit. If the file contains the time of the photo, the app also offers to measure a shadow: click the foot and top of something upright, the tip of its shadow and the horizon. The height of the sun then leaves only certain bands on the globe.
3. Type a clue, such as a country or a name on a sign, or choose **No idea**. The AI then shades the area where the photo was probably taken and says how large it is.
4. Make the area smaller: rule out countries or spots with **Not here**, or press **W** for a wider area. Click the globe or choose a country, then press **S** to find spots nearby where everything you marked lies close together, or type a name you can read in the photo. The map around it is downloaded once and saved in `data/regions`.
5. Click where the photographer stood, turn with **J** and **L**, then press **V**.
   Press **E** in any of these views to open Google Street View at that spot, looking the same way. This needs internet and sends Google the position, never the photo.
   Press **C** to compare your photo with free street pictures from Panoramax, up to 200 of them. This takes about 80 seconds. Click the map first if you suspect a place: the app then searches 250 m around it instead of the whole map. Choose a match with **1** to **6** and check it by eye.
6. Press **P**, click a building corner in the photo, then click the same corner on the model or the map. Set at least five pins, spread from left to right and from near to far.
7. Press **G** to fit. Correct by hand if needed, then press **Space**.

</details>

<details>
<summary><b>Photo tools</b></summary>

They stay available while you answer the questions. Scroll to zoom, drag to move, and press **V** to swap the photo and the globe.

| Key | Tool | Shows |
|---|---|---|
| 0 | Photo | the photo itself |
| 1 | Magnifier | small and dark details |
| 2 | Clone detection | areas that appear twice |
| 3 | Error level | parts that react differently to being saved again |
| 4 | Noise | the grain without the picture |
| 5 | Level sweep | a narrow slice of brightness |
| 6 | Light direction | where brightness changes (luminance gradient) |
| 7 | PCA | colours sorted by how much they vary |
| 8 | Metadata | what the camera and programs wrote |
| 9 | Geo tags | the saved position |
| | Hidden preview, Credentials, JPEG, Text in file | preview image, C2PA history, how the file was saved, readable text |

These tools give hints, not proof. In a test with 29 photos, clone detection found 21 of 29 planted copies and marked something on 2 of 29 untouched photos. The signature of Content Credentials is not checked.

</details>

<details>
<summary><b>Keys</b></summary>

| Key | While adjusting | After the lock |
|---|---|---|
| W A S D | move | fly |
| J L / I K | turn / tilt | turn / tilt |
| R F | camera height | up, down |
| N M / U O | zoom / roll | |
| X / B | fine steps / blink | |
| P / Z | add pin / undo pin | P replays the flight |
| T | last pin marks the foot of the wall | |
| G | auto-fit | |
| V | back to the map | back to the photo |
| C | | copy the position |
| E | Street View | Street View |
| Space | lock | |

</details>

<details>
<summary><b>Files and tests</b></summary>

- `app.py`: local server, map download and name search
- `desktop.py`, `install.py`: app window, installation and shortcut
- `web/js/lab.js`, `lab-worker.js`, `forensics.js`, `metadata.js`: photo tools, their image maths and the file reader
- `ai.py`: location AI, in a process of its own; guesses the region and compares street pictures
- `streets.py`: finds and downloads the street pictures
- `web/js/find.js`, `guess.js`, `globe.js`: questions, how answers and AI are combined, globe
- `web/js/solver.js`: camera maths
- `web/js/scene.js`: 3D view and photo projection
- `web/js/main.js`: screens, keys and pins
- `web/js/map.js`, `dots.js`, `exif.js`: maps, dot lettering, photo metadata

Run the tests:

```
python -m unittest discover -s tests
npm test
```

`npm test` needs Node.js, but the app itself does not.

</details>

## License

The code is under the [MIT License](LICENSE). The map data, the photos, the town list and the other material listed below keep their own licenses.

<details>
<summary><b>Credits</b></summary>

- Map data: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). In the demo map, six building heights were measured in the photo.
- Demo photo: [Radziwiłłowska street](https://commons.wikimedia.org/wiki/File:Radziwi%C5%82%C5%82owska_street,_view_from_S,_Weso%C5%82a,_Krak%C3%B3w,_Poland.jpg) by Zygmunt Put, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), resized. The screenshots show the same photo and are under the same license.
- Location AI: [GeoCLIP](https://github.com/VicenteVivan/geo-clip)
- Name search: [Nominatim](https://nominatim.org), © OpenStreetMap contributors
- Countries: [Natural Earth](https://www.naturalearthdata.com). Towns: [GeoNames](https://www.geonames.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Street pictures: Panoramax contributors, each under the license shown beside the picture
- Time zones of towns: GeoNames, CC BY 4.0
- Terrain and coasts: ETOPO5, NOAA National Centers for Environmental Information
- Climate zones: Kottek et al. (2006), World Map of the Köppen-Geiger climate classification updated
- The choice of photo tools follows [Forensically](https://29a.ch/photo-forensics/) by Jonas Wagner. The code is our own.
- 3D library: [three.js](https://threejs.org), MIT licence

</details>
