# Geolocation

Find out where a photo was taken by fitting a 3D map over it. When the model fits, lock it and fly through the photo in 3D.

## Start

You need Python 3.10 or newer and a current browser. There is nothing to install.

    python app.py

The browser opens by itself. Choose **Try the Kraków demo**, press **G** to fit the model and **Space** to lock it.

## Use your own photo

1. Open a photo (JPEG, PNG or WebP). If it contains a GPS position, the app fills it in.
2. Download the map around the place. This needs internet once. The area is then saved in `data/regions` and works offline.
3. Click where the photographer stood, turn with **J** and **L**, then press **V**.
4. Press **P**, click a building corner in the photo, then click the same corner on the model or the map. Set at least five pins, spread from left to right and from near to far.
5. Press **G** to fit. Correct by hand if needed, then press **Space**.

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
- The app does not guess the region by itself yet. You need a rough idea of the place.

## Tests

    python -m unittest discover -s tests
    npm test

`npm test` needs Node.js, but the app itself does not.

## Files

- `app.py`: local server and map download
- `web/js/solver.js`: camera maths
- `web/js/scene.js`: 3D view and photo projection
- `web/js/main.js`: screens, keys and pins
- `web/js/map.js`, `dots.js`, `exif.js`: maps, dot lettering, photo metadata

## Credits

- Map data: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). In the demo map, six building heights were measured in the photo.
- Demo photo: [Radziwiłłowska street](https://commons.wikimedia.org/wiki/File:Radziwi%C5%82%C5%82owska_street,_view_from_S,_Weso%C5%82a,_Krak%C3%B3w,_Poland.jpg) by Zygmunt Put, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), resized
- 3D library: [three.js](https://threejs.org), MIT licence
