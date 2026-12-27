// Combines the user's answers with the AI's guesses. No browser code, so Node can test it.
//
// Every answer multiplies the chance of a place by a number between 0 and 1. No number is 0,
// because people make mistakes: a wrong answer should weaken the right place, not delete it.

import { sunFits } from './sun.js';

// Climate groups in world.json: 0 rainforest, 1 savanna, 2 hot dry, 3 cold dry, 4 Mediterranean,
// 5 humid subtropical, 6 mild oceanic, 7 snowy winters, 8 polar and high mountains.
const NATURE = {
  snow:   [0.02, 0.02, 0.03, 0.4, 0.15, 0.2, 0.35, 0.9, 1],
  green:  [0.5, 0.5, 0.06, 0.2, 0.5, 1, 1, 0.9, 0.2],
  dry:    [0.05, 0.5, 1, 1, 0.7, 0.15, 0.08, 0.1, 0.15],
  palms:  [1, 0.9, 0.5, 0.05, 0.5, 0.5, 0.08, 0.02, 0.01],
};

// Land dots also know: coast (0 or 1), terrain (0 flat, 1 hills, 2 mountains), people (0 empty, 1 towns, 2 big city).
// One dot covers 10,000 km², so a flat street in the mountains must stay possible.
const GROUND = { flat: [1, 0.6, 0.25], hills: [0.25, 1, 0.6], mountains: [0.02, 0.3, 1] };
const PLACE = { city: [0.03, 0.5, 1], village: [0.6, 1, 0.8], wild: [1, 0.7, 0.4] };

export const QUESTIONS = [
  { id: 'side', ask: 'Which side do cars drive on?', options: [['left', 'Left'], ['right', 'Right']] },
  { id: 'script', ask: 'What does the writing look like?', options: [
    ['l', 'Latin', 'Aa'], ['c', 'Cyrillic', 'Жд'], ['a', 'Arabic', 'عر'], ['j', 'Chinese, Japanese, Korean', '漢한'], ['o', 'Another alphabet', 'Ωไ']] },
  { id: 'nature', ask: 'What grows there?', options: [
    ['green', 'Green trees or grass'], ['palms', 'Palms or jungle'], ['dry', 'Little, it is dry'], ['snow', 'Nothing, there is snow']] },
  { id: 'ground', ask: 'How does the land look?', options: [['flat', 'Flat'], ['hills', 'Hills'], ['mountains', 'High mountains']] },
  { id: 'sea', ask: 'Can you see the sea?', options: [['yes', 'Yes, sea or beach']] },
  { id: 'place', ask: 'What kind of place is it?', options: [['city', 'City'], ['village', 'Small town or village'], ['wild', 'Hardly any houses']] },
];

/** Things that are too common to find a country, but together they find a street. */
export const NEARBY = [['station', 'Train station'], ['tram', 'Tram stop'], ['fuel', 'Petrol station'], ['church', 'Church'], ['mosque', 'Mosque'], ['supermarket', 'Supermarket'],
  ['hotel', 'Hotel'], ['school', 'School'], ['river', 'River'], ['harbour', 'Harbour'], ['castle', 'Castle'], ['wind', 'Wind turbine']];

export const plain = (text) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/ß/g, 'ss').trim();

export function kilometres(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** How well one land dot fits all answers. Unanswered questions do not change anything. */
export function fits(world, dot, answers) {
  const [lat, lon, c, climate, coast, terrain, people, zone] = dot, country = world.countries[c];
  let chance = 1;
  if (answers.side) chance *= (country[3] === 1) === (answers.side === 'left') ? 1 : 0.03;
  if (answers.script) {
    const has = country[4].includes(answers.script);
    // Latin letters also appear on many signs in countries with their own alphabet.
    chance *= has ? 1 : answers.script === 'l' ? 0.15 : 0.02;
  }
  if (answers.nature) chance *= NATURE[answers.nature][climate];
  if (answers.ground) chance *= GROUND[answers.ground][terrain];
  if (answers.sea) chance *= coast ? 1 : 0.04;
  if (answers.place) chance *= PLACE[answers.place][people];
  if (answers.sun) chance *= sunFits(answers.sun, lat, lon, zone);
  if (answers.idea?.countries?.length) chance *= answers.idea.countries.includes(c) ? 1 : 0.01;
  if (answers.idea?.city) chance *= Math.max(0.005, Math.exp(-((kilometres(lat, lon, answers.idea.city[1], answers.idea.city[2]) / 90) ** 2)));
  return chance;
}

/** Understands "Poland", "Polen", "Kraków" or "krakow". Returns null for anything else. */
export function readIdea(world, cities, text) {
  const t = plain(text);
  if (t.length < 2) return null;
  const countries = world.countries.flatMap((c, i) => (plain(c[0]) === t || plain(c[1]) === t || (t.length === 2 && c[2].toLowerCase() === t) ? [i] : []));
  if (countries.length) return { label: world.countries[countries[0]][0], countries };
  const city = cities.find((c) => plain(c[0]) === t);   // the list starts with the largest cities
  return city ? { label: city[0], city } : null;
}

/** Fast search for the nearest land dot, using boxes of 5 degrees. */
export function makeFinder(dots) {
  const boxes = new Map(), key = (a, b) => a * 100 + b, row = (lat) => Math.floor((lat + 90) / 5), col = (lon) => (Math.floor((lon + 180) / 5) + 72) % 72;
  dots.forEach((d, i) => { const k = key(row(d[0]), col(d[1])); boxes.has(k) ? boxes.get(k).push(i) : boxes.set(k, [i]); });
  return (lat, lon) => {
    let best = -1, near = Infinity;
    for (let reach = 1; reach < 8 && best < 0; reach++)
      for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++)
        for (const i of boxes.get(key(row(lat) + a, (col(lon) + b + 72) % 72)) ?? []) {
          const d = kilometres(lat, lon, dots[i][0], dots[i][1]);
          if (d < near) { near = d; best = i; }
        }
    return best;
  };
}

/** Land that one dot stands for: Earth's surface divided by the 52,000 points it was sampled with. */
export const DOT_KM2 = 510.07e6 / 52000;

/**
 * Turns the AI's single points into a smooth hill of chances on the land dots.
 * The AI compares with a fixed list of places, so the ground between them must count as well:
 * every point is spread like a bell curve, with a typical width of `blur` kilometres.
 */
export function makeSpread(dots, find, blur = 150) {
  const RAD = Math.PI / 180, xyz = dots.map(([lat, lon]) => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)]);
  const order = dots.map((_, i) => i).sort((a, b) => dots[a][0] - dots[b][0]), reach = 3 * blur, limit = (reach / 6371) ** 2;
  return (points) => {
    const mass = new Float64Array(dots.length), out = new Float64Array(dots.length);
    for (const [lat, lon, p] of points) mass[find(lat, lon)] += p;
    let low = 0;
    for (const i of order) {
      while (dots[order[low]][0] < dots[i][0] - reach / 111) low++;
      if (!mass[i]) continue;
      const near = []; let sum = 0;
      for (let n = low; n < order.length && dots[order[n]][0] <= dots[i][0] + reach / 111; n++) {
        const j = order[n], d2 = (xyz[i][0] - xyz[j][0]) ** 2 + (xyz[i][1] - xyz[j][1]) ** 2 + (xyz[i][2] - xyz[j][2]) ** 2;
        if (d2 > limit) continue;
        const w = Math.exp((-d2 * 6371 ** 2) / (2 * blur * blur));
        near.push([j, w]); sum += w;
      }
      for (const [j, w] of near) out[j] += (mass[i] * w) / sum;   // nothing gets lost at a coast
    }
    return out;
  };
}

/**
 * The chance of every land dot; together they add up to 1.
 * `seen` comes from the AI (null without it), `out` holds what the user ruled out.
 */
export function chances(world, seen, answers, out = { countries: [], spots: [] }) {
  const n = world.dots.length, unsaid = seen ? Math.max(0, 1 - seen.reduce((s, p) => s + p, 0)) : 1;
  const chance = Float64Array.from(world.dots, (d, i) => {
    if (out.countries.includes(d[2]) || out.spots.some((s) => kilometres(d[0], d[1], s.lat, s.lon) < s.radius)) return 0;
    return ((seen ? seen[i] : 0) + unsaid / n) * fits(world, d, answers);   // what the AI left open could be anywhere
  });
  const total = chance.reduce((s, p) => s + p, 0);
  return total ? chance.map((p) => p / total) : chance;
}

/** The smallest area that holds `share` of the chance. The most likely dot comes first. */
export function searchArea(chance, share) {
  const order = Array.from(chance.keys()).filter((i) => chance[i] > 0).sort((a, b) => chance[b] - chance[a]);
  let sum = 0, n = 0;
  while (n < order.length && sum < share) sum += chance[order[n++]];
  return { dots: order.slice(0, n), km2: n * DOT_KM2 };
}

/** The countries inside an area, most likely first, each with its own dots. */
export function byCountry(world, chance, dots) {
  const found = new Map();
  for (const i of dots) {
    const id = world.dots[i][2];
    if (!found.has(id)) found.set(id, { id, name: world.countries[id][0], p: 0, dots: [] });
    const c = found.get(id); c.p += chance[i]; c.dots.push(i);
  }
  return [...found.values()].sort((a, b) => b.p - a.p);
}

/** The middle of some dots and how far they spread, so that the globe can show all of them. */
export function frame(world, dots) {
  const RAD = Math.PI / 180; let x = 0, y = 0, z = 0;
  for (const i of dots) { const [lat, lon] = world.dots[i]; x += Math.cos(lat * RAD) * Math.sin(lon * RAD); y += Math.sin(lat * RAD); z += Math.cos(lat * RAD) * Math.cos(lon * RAD); }
  const lat = Math.asin(y / (Math.hypot(x, y, z) || 1)) / RAD, lon = Math.atan2(x, z) / RAD;
  const far = dots.map((i) => kilometres(lat, lon, world.dots[i][0], world.dots[i][1])).sort((a, b) => a - b);
  const angle = Math.min(Math.PI / 2, (far[Math.floor(far.length * 0.9)] ?? 0) / 6371 + 0.05);
  return { lat, lon, zoom: Math.max(1, Math.min(6, 0.75 / Math.sin(angle))) };
}

/** A size in words: ["720,000 km²", "about twice the size of Germany"]. */
export function sizeText(km2, land) {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(km2 || 1)) - 1), times = km2 / 357_000;
  const like = times < 0.75 ? `about ${Math.max(1, Math.round(times * 100))}% of Germany`
    : times < 1.5 ? 'about the size of Germany' : times < 2.5 ? 'about twice the size of Germany'
      : times < 20 ? `about ${Math.round(times)} times the size of Germany` : `about ${Math.round((100 * km2) / land)}% of all land`;
  return [`${(Math.round(km2 / step) * step).toLocaleString('en')} km²`, like];
}

/** The best-known town near a point: big towns may be a little further away than small ones. */
export function townNear(cities, lat, lon) {
  let best = null, score = Infinity;
  for (const c of cities) {
    if (Math.abs(c[1] - lat) > 3) continue;
    const s = (kilometres(lat, lon, c[1], c[2]) + 5) / Math.max(15, c[4]) ** 0.35;
    if (s < score) { score = s; best = c; }
  }
  return best;
}

/** "50.06, 19.94" and similar. */
export function readCoordinates(text) {
  const m = text.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  return m && Math.abs(m[1]) <= 85 && Math.abs(m[2]) <= 180 ? [Number(m[1]), Number(m[2])] : null;
}

/** The best street picture of every spot: pictures less than 25 m apart show the same place. */
export function bestSpots(results, most = 6) {
  const spots = [];
  for (const r of results) if (spots.length < most && spots.every((s) => kilometres(s.lat, s.lon, r.lat, r.lon) > 0.025)) spots.push(r);
  return spots;
}
