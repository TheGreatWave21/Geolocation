import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fits, readIdea, makeFinder, makeSpread, chances, searchArea, byCountry, frame, sizeText, DOT_KM2, townNear, readCoordinates, kilometres, bestSpots } from '../web/js/guess.js';

const load = (n) => JSON.parse(readFileSync(new URL('../web/data/' + n, import.meta.url), 'utf8'));
const world = load('world.json'), cities = load('cities.json'), find = makeFinder(world.dots);
const at = (lat, lon) => world.dots[find(lat, lon)], name = (d) => world.countries[d[2]][0];

test('the nearest dot lies in the right country', () => {
  for (const [lat, lon, n] of [[50.06, 19.94, 'Poland'], [-19.9, -43.9, 'Brazil'], [52.7, -1.8, 'United Kingdom'], [35.7, 139.5, 'Japan'], [-25, 134, 'Australia'], [66, -170.5, 'Russian Federation']]) assert.equal(name(at(lat, lon)), n);
});
test('the finder agrees with a slow search over all dots', () => {
  for (const [lat, lon] of [[0, 0], [-40, 175], [70, 179.9], [21, -157], [48, 2]]) {
    const slow = Math.min(...world.dots.map((d) => kilometres(lat, lon, d[0], d[1]))), d = at(lat, lon);
    assert.ok(Math.abs(kilometres(lat, lon, d[0], d[1]) - slow) < 1e-6);
  }
});
test('answers favour the right countries and never exclude one completely', () => {
  const uk = at(52.7, -1.8), fr = at(47, 2), ru = at(55.7, 37.6), eg = at(27, 30), br = at(-3, -60);
  assert.ok(fits(world, uk, { side: 'left' }) > 10 * fits(world, fr, { side: 'left' }));
  assert.ok(fits(world, ru, { script: 'c' }) > 10 * fits(world, fr, { script: 'c' }));
  assert.ok(fits(world, eg, { nature: 'dry' }) > fits(world, uk, { nature: 'dry' }));
  assert.ok(fits(world, br, { nature: 'palms' }) > fits(world, ru, { nature: 'palms' }));
  for (const d of world.dots) assert.ok(fits(world, d, { side: 'left', script: 'j', nature: 'snow' }) > 0);
  assert.equal(fits(world, uk, {}), 1);
});
test('sea, terrain and town size favour the right places', () => {
  const [bergen, moscow, innsbruck, berlin, sahara] = [[60.4, 5.3], [55.75, 37.6], [47.27, 11.4], [52.5, 13.4], [24, 8]].map((p) => at(...p));
  const better = (a, b, answers) => assert.ok(fits(world, a, answers) > 1.5 * fits(world, b, answers), JSON.stringify(answers));
  better(bergen, moscow, { sea: 'yes' }); better(innsbruck, berlin, { ground: 'mountains' }); better(berlin, innsbruck, { ground: 'flat' }); better(berlin, sahara, { place: 'city' });
});
test('ideas are understood in English, German and without accents', () => {
  for (const t of ['Poland', 'polen', 'PL']) assert.equal(readIdea(world, cities, t).label, 'Poland');
  for (const t of ['Kraków', 'krakow']) assert.equal(readIdea(world, cities, t).label, 'Kraków');
  assert.equal(readIdea(world, cities, 'Ascot Premium Hotel'), null);
  assert.equal(readIdea(world, cities, ''), null);
});
const spread = makeSpread(world.dots, find), sum = (a) => a.reduce((x, y) => x + y, 0);
const seen = spread([[48.9, 2.3, 0.5], [51.5, -0.1, 0.3], [51.6, -0.2, 0.1]]);
const first = (chance) => byCountry(world, chance, searchArea(chance, 0.8).dots)[0].name;

test('spreading keeps the total chance, also at coasts and at the date line', () => {
  assert.ok(Math.abs(sum(seen) - 0.9) < 1e-9);
  assert.ok(Math.abs(sum(spread([[66, 179.9, 0.6], [-17, 178, 0.4]])) - 1) < 1e-9);
});
test('chances add up to 1 and no place is lost unless the user rules it out', () => {
  const c = chances(world, seen, { side: 'left' });
  assert.ok(Math.abs(sum(c) - 1) < 1e-9 && c.every((p) => p > 0));
  assert.ok(Math.abs(sum(chances(world, null, {})) - 1) < 1e-9);
});
test('answers move the search area to the right country', () => {
  assert.equal(first(chances(world, seen, {})), 'France');
  assert.equal(first(chances(world, seen, { side: 'left' })), 'United Kingdom');
});
test('ruling out a country or a spot removes it and only it', () => {
  const fr = world.dots[find(48.9, 2.3)][2], c = chances(world, seen, {}, { countries: [fr], spots: [] });
  assert.ok(world.dots.every((d, i) => (c[i] === 0) === (d[2] === fr)));
  assert.equal(first(c), 'United Kingdom');
  const s = chances(world, seen, {}, { countries: [], spots: [{ lat: 48.9, lon: 2.3, radius: 200 }] });
  assert.ok(world.dots.every((d, i) => (s[i] === 0) === (kilometres(d[0], d[1], 48.9, 2.3) < 200)));
  assert.equal(searchArea(chances(world, seen, {}, { countries: world.countries.map((_, i) => i), spots: [] }), 0.8).dots.length, 0);
});
test('a larger share gives a larger area that contains the smaller one', () => {
  const c = chances(world, seen, {}), small = searchArea(c, 0.8), large = searchArea(c, 0.95);
  assert.ok(large.km2 > small.km2 && small.dots.every((i) => large.dots.includes(i)));
  assert.ok(sum(small.dots.map((i) => c[i])) >= 0.8);
});
test('dot counts give real country sizes', () => {
  for (const [n, km2] of [['Germany', 357e3], ['Brazil', 8.516e6], ['Australia', 7.692e6]]) {
    const size = world.dots.filter((d) => name(d) === n).length * DOT_KM2;
    assert.ok(Math.abs(size / km2 - 1) < 0.05, `${n} ${size}`);
  }
  assert.deepEqual(sizeText(716_000, 135e6), ['720,000 km²', 'about twice the size of Germany']);
});
test('the globe is framed around the area, also across the date line', () => {
  const f = frame(world, [find(66, 179), find(66, -179)]);
  assert.ok(Math.abs(f.lat - 66) < 2 && Math.abs(Math.abs(f.lon) - 180) < 3 && f.zoom > 4);
});
test('coordinates are recognised, other text is not', () => {
  assert.deepEqual(readCoordinates('50.06, -19.94'), [50.06, -19.94]);
  for (const t of ['Main Street 5', '95, 10', 'Paris', '12']) assert.equal(readCoordinates(t), null);
});

test('street matches: the best picture of every spot, at most six', () => {
  const at = (m, score) => ({ lat: 45 + m / 111200, lon: 5, score });
  assert.deepEqual(bestSpots([at(0, 9), at(10, 8), at(40, 7), at(20, 6)]).map((r) => r.score), [9, 7]);
  assert.equal(bestSpots(Array.from({ length: 20 }, (_, i) => at(i * 100, 20 - i))).length, 6);
});
