# Geolocation

Find out where a photo was taken by fitting a 3D map over it. When the model fits, lock it and fly through the photo in 3D.

## Install on Windows

You need Python 3.10 or newer and about 6.5 GB of free space, almost all of it for the location AI.

    python install.py

Then open **Geolocation** from the Start menu. To keep it on the taskbar, right-click its icon while it runs and choose **Pin to taskbar**. `python install.py --no-ai` leaves out the AI: the questions, the name search and everything after them still work.

Without installing anything, `python app.py` runs the app in the browser.

The Kraków demo has no button at the moment. It still opens at `http://127.0.0.1:8710/?demo` while the app runs.

## Use your own photo

1. Open a photo (JPEG, PNG or WebP). If it contains a GPS position, the app offers to go there. The photo opens large, with the photo tools below it (see further down).
2. Answer up to six questions about what you see, then mark what else is around, such as a train station or a church. **N** means "not sure". The globe fades the places that no longer fit. If the file contains the time of the photo, the app also offers to measure a shadow: click the foot and top of something upright, the tip of its shadow and the horizon. The height of the sun then leaves only certain bands on the globe.
3. Type a clue, such as a country or a name on a sign, or choose **No idea**. The AI then shades the area where the photo was probably taken and says how large it is.
4. Make the area smaller: rule out countries or spots with **Not here**, or press **W** for a wider area. Click the globe or choose a country, then press **S** to find spots nearby where everything you marked lies close together, or type a name you can read in the photo. The map around it is downloaded once and saved in `data/regions`.
5. Click where the photographer stood, turn with **J** and **L**, then press **V**.
   Press **E** in any of these views to open Google Street View at that spot, looking the same way. This needs internet and sends Google the position, never the photo.
   Press **C** to compare your photo with free street pictures from Panoramax, up to 200 of them. This takes about 80 seconds. Click the map first if you suspect a place: the app then searches 250 m around it instead of the whole map. Choose a match with **1** to **6** and check it by eye.
6. Press **P**, click a building corner in the photo, then click the same corner on the model or the map. Set at least five pins, spread from left to right and from near to far.
7. Press **G** to fit. Correct by hand if needed, then press **Space**.

The photo never leaves the computer. The name search sends only the typed text and a rough area to OpenStreetMap's Nominatim service. The surroundings search sends only the chosen spot and the kinds of places to the Overpass service. The street comparison sends only the map area to Panoramax; the AI compares the pictures on this computer.

## Photo tools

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

## Keys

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
| Space | lock | |

## How far to trust the result

- **px error** shows how far the model is from your pins. A small value alone proves little, because four pins can always be fitted closely.
- **A bad pin could shift it ... m** leaves out each pin in turn and solves again. This is the better sign of a reliable position.
- The ground is assumed to be flat. Building heights come from OpenStreetMap, often only from the number of floors.
- After the lock, cars, trees and people are smeared over the road and walls, because the map does not contain them.
- The AI finds a region, not a street. The shaded area holds 80% of the chance. In a test with 14 new photos it contained the right place 12 times, and its typical size was 765,000 km², about twice Germany. The wider area (95%) contained it all 14 times, but was typically 2.1 million km². Answering the questions made the typical area about 19% smaller, but one answer pushed the right place out (11 of 14 left inside).

- The street comparison suggests, it does not prove. In a test with 33 photos from six towns, each with a street picture by somebody else less than 25 m away, the right spot came first for 14 and was among the six suggestions for 25. A wrong town gets similar scores, so the score is not shown. Panoramax covers mainly France and its neighbours; many places have no pictures at all.
- The shadow measurement needs flat ground, an upright object, a camera clock that showed local time and a photo that was not cropped. It has been tested with a computer-drawn scene, not yet with a real photo.

## Tests

    python -m unittest discover -s tests
    npm test

`npm test` needs Node.js, but the app itself does not.

## Files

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

## License

The code is under the [MIT License](LICENSE). The map data, the demo photo, the town list and the other material listed below keep their own licenses.

## Credits

- Map data: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). In the demo map, six building heights were measured in the photo.
- Demo photo: [Radziwiłłowska street](https://commons.wikimedia.org/wiki/File:Radziwi%C5%82%C5%82owska_street,_view_from_S,_Weso%C5%82a,_Krak%C3%B3w,_Poland.jpg) by Zygmunt Put, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), resized
- Location AI: [GeoCLIP](https://github.com/VicenteVivan/geo-clip)
- Name search: [Nominatim](https://nominatim.org), © OpenStreetMap contributors
- Countries: [Natural Earth](https://www.naturalearthdata.com). Towns: [GeoNames](https://www.geonames.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Street pictures: Panoramax contributors, each under the license shown beside the picture
- Time zones of towns: GeoNames, CC BY 4.0
- Terrain and coasts: ETOPO5, NOAA National Centers for Environmental Information
- Climate zones: Kottek et al. (2006), World Map of the Köppen-Geiger climate classification updated
- The choice of photo tools follows [Forensically](https://29a.ch/photo-forensics/) by Jonas Wagner. The code is our own.
- 3D library: [three.js](https://threejs.org), MIT licence
