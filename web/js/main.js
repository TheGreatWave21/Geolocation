import { View } from './scene.js';
import { Find } from './find.js';
import { Lab } from './lab.js';
import { Streets } from './streets.js';
import { readExif } from './exif.js';
import { dotText } from './dots.js';
import { drawMap, drawMini, drawPicker, nearestCorner } from './map.js';
import { project, solve, wobble, pinErrors, unknowns, rms, toLatLon, toLocal, wrap } from './solver.js';

const $ = (id) => document.getElementById(id), body = document.body, DEG = Math.PI / 180, EYE = 1.7;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const view = new View($('view'));

const app = {
  screen: 'start', photo: null, region: null, pose: null, pins: [], pinning: null, wobble: undefined,
  fine: false, blink: false, map: { centre: [0, 0], scale: 1.4 }, miniScale: 2.4, landmarks: [], fly: null,
};
const down = new Set();
let dirty = true, movedAt = 0;
const redraw = () => { dirty = true; };

// ---------- small helpers

let hintTimer;
function hint(text, seconds = 0) {
  clearTimeout(hintTimer);
  $('hint').textContent = text;
  if (seconds) hintTimer = setTimeout(() => hint(standingHint()), seconds * 1000);
}
function standingHint() {
  if (app.screen === 'place') return app.pose ? 'Turn with J and L, then press V to see the photo' : '';
  if (app.pinning) return app.pinning.u === undefined ? 'Click a building corner in the photo' : 'Now click the same corner, on the turquoise model or on the map';
  return '';
}
async function api(path, options) {
  let answer;
  try { answer = await fetch(path, options); } catch { throw new Error('The local server is not running. Start app.py again.'); }
  const data = await answer.json();
  if (!answer.ok) throw new Error(data.error);
  return data;
}
/** Where the photo sits on the screen: centred and as large as possible. */
function box() {
  const { W, H } = app.photo, s = Math.min(innerWidth / W, innerHeight / H);
  return { x: (innerWidth - W * s) / 2, y: (innerHeight - H * s) / 2, w: W * s, h: H * s, s };
}
const halfView = () => Math.atan(app.photo.W / 2 / app.pose.f);
const poseMoved = () => { app.wobble = undefined; movedAt = performance.now(); redraw(); };

function go(screen) {
  app.screen = screen; app.pinning = null; app.blink = false;
  body.dataset.screen = screen;
  body.className = screen === 'place' && app.pose ? 'ready' : '';
  $('photo').classList.toggle('colour', screen === 'locked');
  $('photo').style.opacity = 1;
  $('labels').replaceChildren(); app.landmarks = [];
  down.clear(); buildKeys(); hint(standingHint()); movedAt = 0; redraw();
}

// ---------- photo and map area

async function usePhoto(url, credit = '') {
  const image = $('photo');
  image.src = $('areaPhoto').src = url;
  await image.decode();
  app.photo = { W: image.naturalWidth, H: image.naturalHeight, credit };
  view.setPhoto(image, app.photo.W, app.photo.H);
  Object.assign(app, { pose: null, pins: [], region: null });
  streets.reset();
}
function useRegion(region) {
  app.region = region;
  view.setRegion(region);
  app.map = { centre: [0, 0], scale: Math.min(innerWidth, innerHeight) / (region.radius * 1.4) };
}
async function openFile(file) {
  if (!file) return;
  try {
    const buffer = await file.arrayBuffer(), facts = readExif(buffer);
    await usePhoto(URL.createObjectURL(file));
    app.facts = facts;
    go('find');
    lab.open(file, $('photo'), buffer).catch((e) => lab.note(e.message));
    find.start($('photo').src, $('photo'), { ...facts, taken: lab.facts.taken }).catch((e) => alertStart(e.message));
  } catch (error) {
    alertStart(error.name === 'EncodingError' ? 'This file cannot be opened. Use a JPEG, PNG or WebP photo.'
      : error.name === 'NotReadableError' ? 'Windows did not let the app read this file. Copy it to another folder and try again.' : error.message);
  }
}
function alertStart(text) { go('start'); document.querySelector('#start .soft').textContent = text; }

/** Open the map around a point: a saved one if it covers the point, otherwise a new download. */
async function openArea(lat, lon, label) {
  const saved = (await api('/api/regions')).find((r) => Math.hypot(...toLocal(r, lat, lon)) < r.radius * 0.6);
  const region = saved ? await api('/api/region/' + saved.id)
    : await api('/api/region', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lat, lon, radius: 500 }) });
  useRegion(region);
  streets.reset();
  Object.assign(app, { pose: null, pins: [], target: { at: toLocal(region, lat, lon), label } });
  app.map.centre = app.target.at; app.map.scale *= 1.6;
  if (app.facts.lat === lat && app.facts.lon === lon) placeCamera(...app.target.at, app.facts.heading);
  go('place');
}
const find = new Find(api, openArea, (...a) => lab.pick(...a)), lab = new Lab((lat, lon) => find.showPlace(lat, lon));
const streets = new Streets(api, (r) => {
  const at = toLocal(app.region, r.lat, r.lon);
  placeCamera(...at);
  if (r.heading !== null) app.pose.yaw = wrap(r.heading * DEG);
  app.map.centre = at;
  body.classList.add('ready'); hint('Same place? Press E to look around in Google Street View, or V to fit the photo', 8); poseMoved();
}, redraw);
/** Search closely around the camera if the user has placed it, otherwise the whole map. */
function compareStreets() {
  const [lat, lon] = app.pose ? toLatLon(app.region, app.pose.x, app.pose.y) : [app.region.lat, app.region.lon];
  streets.start($('photo'), { lat, lon, radius: app.pose ? 250 : app.region.radius });
}
function placeCamera(x, y, heading) {
  const { W, H } = app.photo, old = app.pose;
  const f = old?.f ?? (Math.max(W, H) * (app.facts?.focal35 || 28)) / 36;
  app.pose = { h: EYE, pitch: 0, roll: 0, yaw: heading === undefined ? 0 : wrap(heading * DEG), ...old, f, x, y };
}
async function startDemo() {
  const demo = await api('demo/krakow.json');
  await usePhoto(demo.photo, demo.credit);
  app.facts = {}; app.target = null;
  useRegion(await api('/api/region/' + demo.region));
  app.pose = { ...demo.pose }; app.pins = demo.pins.map((p) => ({ ...p }));
  go('adjust');
  hint('Five corners are already marked. Press G to fit the model');
}

// ---------- pins

function fitNow() {
  const { W, H } = app.photo, info = unknowns(app.pins);
  if (!info.enough) return hint(`Set ${3 - app.pins.length} more ${app.pins.length === 2 ? 'pin' : 'pins'} first. Press P`, 4);
  const answer = solve(app.pose, app.pins, W, H);
  if (!answer) return hint('No camera position fits these pins. Remove a doubtful one with Z', 5);
  app.pose = answer.pose; poseMoved();
  app.wobble = wobble(app.pose, app.pins, W, H);
  hint(answer.spare > 0 ? 'Fitted. Check the lines, then press Space to lock' : 'Fitted, but one more pin is needed to check it', 6);
}
function pinPhotoPoint(event) {
  const b = box(), u = (event.clientX - b.x) / b.s, v = (event.clientY - b.y) / b.s;
  if (app.pinning.u === undefined) {
    if (u < 0 || v < 0 || u > app.photo.W || v > app.photo.H) return;
    app.pinning = { u, v };
    body.classList.add('corner');
  } else if (app.pinning.hover) addPin([app.pinning.hover.x, app.pinning.hover.y]);
  hint(standingHint()); redraw();
}
function addPin([x, y]) {
  app.pins.push({ u: app.pinning.u, v: app.pinning.v, x, y, ground: false });
  stopPinning(); app.wobble = undefined;
  const n = app.pins.length;
  hint(n < 3 ? `Pin ${n} set. ${3 - n} more needed` : 'Press G to fit the model to the pins', 5);
}
function stopPinning() { app.pinning = null; body.classList.remove('pinning', 'corner'); redraw(); }

// ---------- lock and flight

function lock() {
  const { pose } = app;
  view.freeze(pose);
  const middle = innerWidth / 2, marks = app.landmarks.map((m) => ({ ...m, side: m.s.x < middle ? -1 : 1 }));
  go('locked');
  app.landmarks = marks.slice(0, 3);
  play();
}
function play() {
  const p = app.pose, s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  app.fly = {
    start: performance.now(), done: calm, from: { ...p, f: p.f * box().s },
    to: { x: p.x - 44 * s + 12 * c, y: p.y - 44 * c - 12 * s, h: 36, yaw: p.yaw - 7 * DEG, pitch: -26 * DEG, roll: 0, f: innerHeight * 0.95 },
  };
  app.fly.pose = calm ? { ...app.fly.to } : { ...app.fly.from };
  app.fly.reach = calm ? 2000 : 0; app.fly.map = calm ? 1 : 0;
  $('photo').style.opacity = calm ? 0 : 1;
  redraw();
}
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2), part = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
function flight(now) {
  const { fly } = app;
  if (fly.done) return;
  const t = (now - fly.start) / 1000, k = ease(part(t, 1.6, 5.2));
  fly.reach = 1500 * part(t, 0.3, 1.5) ** 2;              // the photo lands on the buildings, near ones first
  $('photo').style.opacity = 1 - part(t, 1.0, 1.7);        // then the flat photo (and its sky) fades away
  fly.map = part(t, 1.6, 2.6);
  for (const key of ['x', 'y', 'h', 'yaw', 'pitch', 'roll']) fly.pose[key] = fly.from[key] + (fly.to[key] - fly.from[key]) * k;
  fly.pose.f = fly.from.f * (fly.to.f / fly.from.f) ** k;
  fly.done = t > 5.2;
  redraw();
}

// ---------- keys

const ADJUST = [['w a s d', 'move'], ['j l', 'turn'], ['i k', 'tilt'], ['n m', 'zoom'], ['r f', 'height'], ['u o', 'roll'], ['x', 'fine'],
  ['b', 'blink'], ['p', 'add pin'], ['t', 'foot of wall'], ['z', 'undo pin'], ['g', 'auto-fit'], ['e', 'Street View'], ['v', 'map'], [' ', 'lock']];
const KEYS = {
  start: [], find: [], adjust: ADJUST,
  place: [['w a s d', 'move'], ['j l', 'turn'], ['c', 'compare streets'], ['e', 'Street View'], ['v', 'see the photo']],
  locked: [['w a s d', 'fly'], ['j l', 'turn'], ['i k', 'tilt'], ['r f', 'up, down'], ['c', 'copy position'], ['e', 'Street View'], ['p', 'replay'], ['v', 'back to photo']],
};
const HELD = new Set('wasdjliknmrfuo');

function buildKeys() {
  $('keys').replaceChildren(...KEYS[app.screen].map(([keys, name]) => {
    const group = document.createElement('span');
    group.dataset.name = name;
    for (const k of keys === ' ' ? [' '] : keys.split(' ')) {
      const b = document.createElement('button');
      b.className = 'key'; b.dataset.key = k; b.textContent = k === ' ' ? 'Space' : k; b.tabIndex = -1;
      b.setAttribute('aria-label', `${k === ' ' ? 'Space' : k.toUpperCase()}: ${name}`);
      b.onpointerdown = (e) => { e.preventDefault(); press(k); };
      b.onpointerup = b.onpointerleave = () => release(k);
      group.append(b);
    }
    return group;
  }));
  markKeys();
}
function markKeys() {
  for (const b of document.querySelectorAll('.key')) {
    const k = b.dataset.key;
    b.classList.toggle('down', down.has(k));
    b.classList.toggle('on', (k === 'x' && app.fine) || (k === 'b' && app.blink) || (k === 'p' && !!app.pinning) || (k === 't' && !!app.pins.at(-1)?.ground && app.screen === 'adjust'));
  }
}
/** Google Street View at the camera's place, looking the same way. Only the position is sent, never the photo. */
function streetView() {
  const [x, y] = app.pose ? [app.pose.x, app.pose.y] : app.target?.at ?? app.map.centre, [lat, lon] = toLatLon(app.region, x, y);
  const look = app.pose ? `&heading=${Math.round((app.pose.yaw / DEG + 360) % 360)}&pitch=${Math.round(app.pose.pitch / DEG)}&fov=${Math.round(Math.max(30, Math.min(100, (2 * halfView()) / DEG)))}` : '';
  const url = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lon.toFixed(6)}${look}`;
  if (window.pywebview?.api?.street_view) window.pywebview.api.street_view(url).catch(() => hint('Street View could not open', 5));
  else window.open(url, '_blank', 'noopener');
  hint('Street View shows the nearest place Google photographed. Compare it with your photo', 7);
}

function press(k) {
  if (app.screen === 'place' && /^[1-6]$/.test(k)) return void streets.pick(Number(k) - 1);
  if (app.screen === 'place' && k === 'c') return compareStreets();
  if (k === 'e' && KEYS[app.screen].some(([keys]) => keys === 'e') && app.region) return streetView();
  if (!KEYS[app.screen].some(([keys]) => (keys === ' ' ? k === ' ' : keys.split(' ').includes(k)))) return;
  if (app.screen === 'place' && !app.pose) return;
  if (HELD.has(k)) { down.add(k); if (app.screen === 'locked' && app.fly) app.fly.done = finishFlight(); }
  else ACTIONS[app.screen][k]?.();
  markKeys(); redraw();
}
function release(k) { if (down.delete(k)) markKeys(); }
function finishFlight() {
  const { fly } = app;
  if (!fly.done) { fly.reach = 1500; fly.map = 1; $('photo').style.opacity = 0; if (fly.pose.h < 3) fly.pose = { ...fly.to }; }
  return true;
}
const ACTIONS = {
  place: { v: () => go('adjust') },
  adjust: {
    x: () => { app.fine = !app.fine; },
    b: () => { app.blink = !app.blink; },
    p: () => { if (app.pinning) stopPinning(); else { app.pinning = {}; body.classList.add('pinning'); } hint(standingHint()); },
    t: () => {
      const last = app.pins.at(-1);
      if (!last) return hint('Set a pin first. Press P', 4);
      last.ground = !last.ground; app.wobble = undefined;
      hint(last.ground ? 'The last pin now marks where the wall meets the ground' : 'The last pin now marks only the edge', 5);
    },
    z: () => { if (app.pinning) stopPinning(); else app.pins.pop(); app.wobble = undefined; hint(standingHint()); },
    g: fitNow, v: () => go('place'), ' ': lock,
  },
  locked: {
    p: play, v: () => go('adjust'),
    c: async () => {
      const text = toLatLon(app.region, app.pose.x, app.pose.y).map((n) => n.toFixed(6)).join(', ');
      try { await navigator.clipboard.writeText(text); hint(`Copied ${text}`, 4); } catch { hint(text, 10); }
    },
  },
};
/** Continuous movement while keys are held. */
function move(dt) {
  if (!down.size) return;
  const locked = app.screen === 'locked', q = locked ? app.fly.pose : app.pose, slow = app.fine && !locked ? 0.12 : 1;
  const axis = (a, b) => (down.has(a) ? 1 : 0) - (down.has(b) ? 1 : 0);
  const walk = (locked ? 32 : 7) * slow * dt, turn = (locked ? 50 : 9 * Math.min(1, 1.6 * halfView())) * DEG * slow * dt;
  const ahead = axis('w', 's') * walk, side = axis('d', 'a') * walk;
  q.x += Math.sin(q.yaw) * ahead + Math.cos(q.yaw) * side;
  q.y += Math.cos(q.yaw) * ahead - Math.sin(q.yaw) * side;
  q.yaw = wrap(q.yaw + axis('l', 'j') * turn * (app.screen === 'place' ? 8 : 1));
  if (app.screen !== 'place') {
    q.pitch = Math.max(-1.5, Math.min(1.5, q.pitch + axis('i', 'k') * turn));
    q.h = Math.max(0.3, q.h + axis('r', 'f') * (locked ? 24 : 1.5) * slow * dt);
  }
  if (app.screen === 'adjust') {
    q.roll += axis('u', 'o') * 3 * DEG * slow * dt;
    q.f = Math.max(app.photo.W * 0.25, Math.min(app.photo.W * 12, q.f * Math.exp(axis('m', 'n') * 0.35 * slow * dt)));
  }
  if (locked) redraw(); else poseMoved();
}

addEventListener('keydown', (e) => {
  if (app.screen === 'find' && e.key === 'Escape') { find.key('esc'); e.preventDefault(); return; }
  if (e.target.matches('select, input:not([type=range], [type=checkbox])') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape' && app.pinning) return press('p');
  const k = e.key.toLowerCase();
  if (app.screen === 'find') {
    if (e.repeat || (k === 'enter' && e.target.matches('button'))) return;
    const tool = lab.key(k);
    if (tool) find.lookAt('photo');
    if (tool || find.key((e.shiftKey ? 'shift+' : '') + k)) e.preventDefault();
    return;
  }
  if (k === ' ' && e.target.matches('button')) return;
  if (k === ' ') e.preventDefault();
  if (!e.repeat) press(k);
});
addEventListener('keyup', (e) => release(e.key.toLowerCase()));
addEventListener('blur', () => { down.clear(); markKeys(); });
addEventListener('resize', () => { view.resize(innerWidth, innerHeight); movedAt = 0; redraw(); });

// ---------- mouse

let mapFrame, miniFrame, drag;
$('map').onpointerdown = (e) => { if (app.region) { drag = { x: e.clientX, y: e.clientY, centre: app.map.centre, moved: false }; $('map').setPointerCapture(e.pointerId); } };
$('map').onpointermove = (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 4) drag.moved = true;
  if (drag.moved) { app.map.centre = [drag.centre[0] - dx / app.map.scale, drag.centre[1] + dy / app.map.scale]; redraw(); }
};
$('map').onpointerup = (e) => {
  if (drag && !drag.moved && mapFrame) {
    placeCamera(...mapFrame.from(e.clientX, e.clientY));
    body.classList.add('ready'); hint(standingHint()); poseMoved();
  }
  drag = null;
};
$('map').onwheel = (e) => {
  if (!mapFrame) return;
  const p = mapFrame.from(e.clientX, e.clientY), old = app.map.scale;
  app.map.scale = Math.max(0.3, Math.min(12, old * Math.exp(-e.deltaY * 0.0015)));
  const k = old / app.map.scale;
  app.map.centre = app.map.centre.map((c, i) => p[i] + (c - p[i]) * k);
  redraw();
};
$('photo').onclick = (e) => { if (app.screen === 'adjust' && app.pinning) pinPhotoPoint(e); };
$('photo').onpointermove = (e) => {
  if (app.pinning?.u === undefined) return;
  app.pinning.hover = view.cornerAt(e.clientX, e.clientY); app.pinning.mapHover = null; redraw();
};
const onMini = (e) => { const r = $('mini').getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
$('mini').onpointermove = (e) => {
  if (app.pinning?.u === undefined || !miniFrame) return;
  app.pinning.mapHover = nearestCorner(app.region, miniFrame.to, ...onMini(e)); app.pinning.hover = null; redraw();
};
$('mini').onclick = (e) => {
  if (app.pinning?.u === undefined || !miniFrame) return;
  const corner = nearestCorner(app.region, miniFrame.to, ...onMini(e));
  if (corner) addPin(corner); else hint('Click closer to a building corner', 3);
};
$('mini').onwheel = (e) => { app.miniScale = Math.max(0.8, Math.min(14, app.miniScale * Math.exp(-e.deltaY * 0.0015))); redraw(); };
$('mini').ontransitionend = redraw;

$('another').onclick = () => $('file').click();
$('street-view').onclick = streetView;
$('compare').onclick = (e) => { compareStreets(); e.currentTarget.blur(); };
$('elsewhere').onclick = () => { if (app.photo.credit) return go('start'); go('find'); find.render(); };
$('open').onclick = () => $('file').click();
$('file').onchange = (e) => { openFile(e.target.files[0]); e.target.value = ''; };
if (new URLSearchParams(location.search).has('demo')) startDemo().catch((e) => alertStart(e.message));   // hidden for now, still used by the tests
addEventListener('dragover', (e) => { e.preventDefault(); body.classList.add('drop'); });
addEventListener('dragleave', () => body.classList.remove('drop'));
addEventListener('drop', (e) => { e.preventDefault(); body.classList.remove('drop'); openFile(e.dataTransfer.files[0]); });

// ---------- drawing

const put = (el, html) => { if (el.dataset.now !== html) { el.innerHTML = html; el.dataset.now = html; } };

function nearestStreet({ x, y }) {
  let name = '', best = 60;
  for (const r of app.region.roads) for (let i = 1; i < r.line.length; i++) {
    const [a, b] = [r.line[i - 1], r.line[i]], dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
    if (d < best) { best = d; name = r.name; }
  }
  return name;
}
/** Whole words only: "Freiburg im Breisgau" becomes "Freiburg im". */
function shortName(name) {
  const cut = name.length > 14 ? name.slice(0, 15).replace(/\s+\S*$/, '') : name;
  return cut.slice(0, 14);
}
function drawWhere() {
  put($('city'), dotText(shortName(app.region.place || 'Unnamed')));
  $('street').textContent = nearestStreet({ x: app.pose.x + 15 * Math.sin(app.pose.yaw), y: app.pose.y + 15 * Math.cos(app.pose.yaw) }) || 'Away from named streets';
  const [lat, lon] = toLatLon(app.region, app.pose.x, app.pose.y);
  $('position').textContent = `${Math.abs(lat).toFixed(5)} ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(5)} ${lon < 0 ? 'W' : 'E'}`;
  $('credit').textContent = [app.region.attribution, app.photo.credit].filter(Boolean).join('. ');
}
function drawCompass() {
  const w = 520, heading = ((app.pose.yaw / DEG) % 360 + 360) % 360, whole = Math.round(heading) % 360;
  let s = '';
  for (let d = -32; d <= 32; d++) {
    const a = (Math.floor(heading) + d + 360) % 360, off = Math.floor(heading) + d - heading, x = w / 2 + off * 7, fade = Math.max(0.12, 1 - Math.abs(off) / 35);
    s += `<circle cx="${x}" cy="22" r="${a % 10 ? 1.4 : 3}" opacity="${fade}"/>`;
    if (a % 10 === 0 && Math.abs(off) > 5) s += `<text x="${x}" y="50" text-anchor="middle" font-size="14" opacity="${fade}">${{ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[a] ?? a}</text>`;
  }
  const number = dotText(whole + '°', 'var(--turq)').replace('<svg', `<svg x="${w / 2 - 26}" y="37" width="52" height="17"`);
  put($('compass'), `<svg width="${w}" height="68" fill="var(--white)">${s}<circle cx="${w / 2}" cy="22" r="6" fill="var(--turq)"/>${number}</svg>`);
}
function drawFit() {
  const { W, H } = app.photo, n = app.pins.length, locked = app.screen === 'locked';
  const errors = app.pins.map((p) => rms(pinErrors(app.pose, [p], W, H))), total = rms(errors), spare = unknowns(app.pins).spare;
  const show = total >= 1000 ? '999' : total >= 100 ? total.toFixed(0) : total.toFixed(1);
  put($('fitNumber'), locked ? dotText('Locked', 'var(--turq)') : dotText(n ? show : '-'));
  const w = app.wobble;
  $('fitText').textContent = !n ? 'No pins yet' : locked ? `${show} px error at ${n} ${n === 1 ? 'pin' : 'pins'}` : `px error at ${n} ${n === 1 ? 'pin' : 'pins'}`;
  $('fitNote').textContent = !n ? (locked ? 'Placed by hand, not checked' : 'Press P to add one')
    : n < 3 ? `${3 - n} more needed for a fit` : spare <= 0 ? 'One more pin is needed to check'
    : w === undefined ? (locked ? 'Not fitted since the last move' : 'Press G to fit')
    : w === null || !Number.isFinite(w) ? 'Position is not reliable yet' : `A bad pin could shift it ${w < 1 ? 'under 1' : Math.round(w)} m`;
  put($('fitBars'), errors.slice(-6).map((e) => `<i>${[5, 4, 3, 2, 1, 0].map((r) => `<b class="${r < Math.max(1, Math.round(e / 3)) ? 'on' : ''}"></b>`).join('')}</i>`).join(''));
}
function drawMarks() {
  const b = box(), { W, H } = app.photo, W1 = 'stroke="var(--white)"', T = 'stroke="var(--turq)"';
  let s = '';
  for (const p of app.pins) {
    const x = b.x + p.u * b.s, y = b.y + p.v * b.s, e = pinErrors(app.pose, [p], W, H), dx = e[0] * b.s, dy = p.ground ? -e[1] * b.s : 0;
    s += `<circle cx="${x}" cy="${y}" r="8" ${W1}/>${p.ground ? `<path d="M${x - 13} ${y + 13}h26" ${W1}/>` : ''}`;
    if (Math.hypot(dx, dy) < 400) s += `<path d="M${x} ${y}l${dx} ${dy}" ${T}/><circle cx="${x + dx}" cy="${y + dy}" r="3" fill="var(--turq)"/>`;
  }
  const q = app.pinning;
  if (q?.u !== undefined) s += `<circle cx="${b.x + q.u * b.s}" cy="${b.y + q.v * b.s}" r="10" ${T}/>`;
  const h = q?.hover ?? (q?.mapHover && { bottom: view.toScreen(...q.mapHover, 0), top: view.toScreen(...q.mapHover, 12) });
  if (h && h.bottom.ahead && h.top.ahead) s += `<path d="M${h.bottom.x} ${h.bottom.y}L${h.top.x} ${h.top.y}" ${W1} stroke-width="4"/>`;
  put($('marks'), s);
}
/** Name pills above their buildings, moved apart so that they never overlap. */
function drawLabels() {
  const holder = $('labels'), used = [], edge = app.screen === 'adjust' ? box() : { x: 0, y: 0, w: innerWidth, h: innerHeight };
  while (holder.children.length > app.landmarks.length) holder.lastChild.remove();
  let lines = '';
  app.landmarks.forEach((m, i) => {
    const el = holder.children[i] ?? holder.appendChild(document.createElement('div')), p = view.toScreen(...m.at);
    const text = m.name.length > 34 ? m.name.slice(0, 32) + '…' : m.name;
    if (el.dataset.name !== m.name + m.distance) {
      el.dataset.name = m.name + m.distance; el.textContent = text;
      el.append(Object.assign(document.createElement('b'), { textContent: `${Math.round(m.distance)} m` }));
    }
    const shown = p.ahead && p.x > edge.x && p.x < edge.x + edge.w && p.y > 190 && p.y < edge.y + edge.h - 90;
    el.hidden = !shown;
    if (!shown) return;
    const w = el.offsetWidth, h = el.offsetHeight, want = m.side ? p.x + (m.side < 0 ? -w - 110 : 110) : p.x - w * 0.6;   // after the lock: beside the street, not on it
    const x = Math.max(12, Math.min(innerWidth - w - 12, want));
    let y = Math.max(172, p.y - (m.side ? 50 : 90));
    const hit = () => used.find((r) => x < r.x + r.w + 8 && x + w + 8 > r.x && y < r.y + r.h + 8 && y + h + 8 > r.y);
    for (let r = hit(), t = 0; r && t < 8; r = hit(), t++) y = r.y + r.h + 10;
    used.push({ x, y, w, h });
    el.style.transform = `translate(${x}px,${y}px)`;
    const above = y + h / 2 < p.y;
    lines += `<path d="M${Math.max(x + 16, Math.min(x + w - 16, p.x))} ${above ? y + h : y}L${p.x} ${p.y}" stroke="var(--white)" stroke-width="1.2"/><circle cx="${p.x}" cy="${p.y}" r="4.5" fill="#000" stroke="var(--white)"/>`;
  });
  return lines;
}
function drawAdjust(now) {
  const b = box();
  Object.assign($('photo').style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' });
  view.drawOverlay(app.pose, app.pose.f * b.s);
  drawWhere(); drawCompass(); drawFit(); drawMarks();
  $('marks').insertAdjacentHTML('afterbegin', drawLabels()); delete $('marks').dataset.now;   // so that the next put() always redraws
  if (app.pinning?.u !== undefined) miniFrame = drawPicker($('mini'), app.region, app.pose, halfView(), app.miniScale, app.pins, app.pinning.mapHover);
  else drawMini($('mini'), app.region, app.pose, halfView());
  // Finding visible buildings is slow, so wait until the camera rests.
  if (movedAt !== null && now - movedAt > 160) { movedAt = null; app.landmarks = view.landmarks(app.pose, b); redraw(); }
}
function drawLocked() {
  const { fly } = app, b = box();
  Object.assign($('photo').style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' });
  view.drawWorld(fly.pose, fly.pose.f, { reach: fly.reach, map: fly.map, beams: Math.hypot(fly.pose.x - app.pose.x, fly.pose.y - app.pose.y, fly.pose.h - app.pose.h) > 6 });
  drawWhere(); drawFit();
  let s = '';
  if (fly.done) {
    s = drawLabels();
    const p = view.toScreen(app.pose.x, app.pose.y, app.pose.h);
    if (p.ahead) s += `<circle cx="${p.x}" cy="${p.y}" r="13" stroke="var(--turq)"/><circle cx="${p.x}" cy="${p.y}" r="6" fill="var(--turq)"/><text x="${p.x + 24}" y="${p.y + 6}" fill="var(--white)" font-size="17">Camera stood here</text>`;
  } else for (const el of $('labels').children) el.hidden = true;
  put($('marks'), s);
}

let last = performance.now();
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  move(dt);
  if (app.screen === 'locked') flight(now);
  body.classList.toggle('blinkoff', app.screen === 'adjust' && app.blink && now % 1000 > 500);
  if (app.screen === 'find' && find.world) { find.globe.draw(dt); if (find.main === 'photo') lab.draw(); }
  if (dirty || (movedAt !== null && app.screen === 'adjust')) {
    dirty = false;
    if (app.screen === 'place') {
      mapFrame = drawMap($('map'), app.region, app.map, app.pose, app.pose ? halfView() : 0, app.pins, app.target, { spots: streets.spots.map((s) => toLocal(app.region, ...s)), found: streets.found.map((r) => toLocal(app.region, r.lat, r.lon)), chosen: streets.chosen });
      if (app.pose) { drawWhere(); drawCompass(); }
    } else if (app.screen === 'adjust') drawAdjust(now);
    else if (app.screen === 'locked') drawLocked();
  }
  requestAnimationFrame(tick);
}

new ResizeObserver(() => body.style.setProperty('--keys', $('keys').offsetHeight + 'px')).observe($('keys'));
$('title').innerHTML = dotText('Geolocation');
view.resize(innerWidth, innerHeight);
requestAnimationFrame(tick);
window.geolocation = { app, find, lab, streets, project };  // handy in the browser console and for tests
