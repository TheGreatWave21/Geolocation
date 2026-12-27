# Geolocation

Find out where a photo was taken by fitting a 3D map over it. When the model fits, lock it and fly through the photo in 3D.

## Install on Windows

You need Python 3.10 or newer and about 6.5 GB of free space, almost all of it for the location AI.

    python install.py

Then open **Geolocation** from the Start menu. To keep it on the taskbar, right-click its icon while it runs and choose **Pin to taskbar**. `python install.py --no-ai` leaves out the AI: the questions, the name search and everything after them still work.

Without installing anything, `python app.py` runs the app in the browser.

To see what it does, choose **Try the Kraków demo**, press **G** to fit the model and **Space** to lock it.

## Use your own photo

1. Open a photo (JPEG, PNG or WebP). If it contains a GPS position, the app offers to go there.
2. Answer up to three questions about what you see. **N** means "not sure". The globe fades the places that no longer fit.
3. Type a clue, such as a country or a name on a sign, or choose **No idea**. The AI then shades the area where the photo was probably taken and says how large it is.
4. Make the area smaller: rule out countries or spots with **Not here**, or press **W** for a wider area. Click the globe or choose a country, then type a name you can read in the photo to find the street. The map around it is downloaded once and saved in `data/regions`.
5. Click where the photographer stood, turn with **J** and **L**, then press **V**.
6. Press **P**, click a building corner in the photo, then click the same corner on the model or the map. Set at least five pins, spread from left to right and from near to far.
7. Press **G** to fit. Correct by hand if needed, then press **Space**.

The photo never leaves the computer. The name search sends only the typed text and a rough area to OpenStreetMap's Nominatim service.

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
- The AI finds a region, not a street. The shaded area holds 80% of the chance. In a test with 14 new photos it contained the right place 12 times, and its typical size was 765,000 km², about twice Germany. The wider area (95%) contained it all 14 times, but was typically 2.1 million km².

## Tests

    python -m unittest discover -s tests
    npm test

`npm test` needs Node.js, but the app itself does not.

## Files

- `app.py`: local server, map download and name search
- `desktop.py`, `install.py`: app window, installation and shortcut
- `ai.py`: location AI, in a process of its own
- `web/js/find.js`, `guess.js`, `globe.js`: questions, how answers and AI are combined, globe
- `web/js/solver.js`: camera maths
- `web/js/scene.js`: 3D view and photo projection
- `web/js/main.js`: screens, keys and pins
- `web/js/map.js`, `dots.js`, `exif.js`: maps, dot lettering, photo metadata

## Credits

- Map data: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). In the demo map, six building heights were measured in the photo.
- Demo photo: [Radziwiłłowska street](https://commons.wikimedia.org/wiki/File:Radziwi%C5%82%C5%82owska_street,_view_from_S,_Weso%C5%82a,_Krak%C3%B3w,_Poland.jpg) by Zygmunt Put, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), resized
- Location AI: [GeoCLIP](https://github.com/VicenteVivan/geo-clip)
- Name search: [Nominatim](https://nominatim.org), © OpenStreetMap contributors
- Countries: [Natural Earth](https://www.naturalearthdata.com). Towns: [GeoNames](https://www.geonames.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Climate zones: Kottek et al. (2006), World Map of the Köppen-Geiger climate classification updated
- 3D library: [three.js](https://threejs.org), MIT licence
