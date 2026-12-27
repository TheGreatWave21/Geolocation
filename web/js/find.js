// The beginning: a photo, a few easy questions, and a globe that narrows down.
import { Globe } from './globe.js';
import { QUESTIONS, NEARBY, fits, readIdea, readCoordinates, makeFinder, makeSpread, chances, searchArea, byCountry, frame, sizeText, townNear, kilometres, DOT_KM2 } from './guess.js';

import { measureSun, sunAnswer } from './sun.js';

const $ = (id) => document.getElementById(id), LETTERS = 'ABCDEFGHIJKLM', STEPS = [...QUESTIONS.map((q) => q.id), 'near', 'sun', 'idea'];
const LIKELY = 0.8, WIDE = 0.95;   // share of the chance inside the search area

function make(tag, props = {}, ...children) {
  const { data, ...rest } = props, e = Object.assign(document.createElement(tag), rest);
  Object.assign(e.dataset, data);
  e.append(...children.filter((c) => c));
  return e;
}

// The four clicks that measure the height of the sun.
const CLICKS = [
  ['foot', 'Click the foot', 'Where a pole, sign or person touches the ground. It must stand upright on flat ground.'],
  ['top', 'Click its top', 'The highest point of the same thing.'],
  ['tip', 'Click the tip of its shadow', 'Where the shadow of that top falls on the ground.'],
  ['level', 'Click the horizon', 'No horizon? Click the heads of people who stand on the same ground as the camera.'],
];

/** A smaller JPEG of the photo, for the AI on this computer. */
export async function smallCopy(image) {
  const s = Math.min(1, 900 / Math.min(image.naturalWidth, image.naturalHeight)), c = document.createElement('canvas');
  c.width = Math.round(image.naturalWidth * s); c.height = Math.round(image.naturalHeight * s);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(image, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.93));
}

export class Find {
  /** `api` talks to the local server, `openArea(lat, lon, label)` loads the map there, `pick` lets the user click points in the photo. */
  constructor(api, openArea, pick) {
    this.api = api; this.openArea = openArea; this.pick = pick;
    this.globe = new Globe($('globe'));
    $('swap').onclick = (e) => { this.swap(); e.currentTarget.blur(); };
    this.ready = Promise.all(['world', 'cities'].map((n) => api(`data/${n}.json`))).then(([world, cities]) => {
      this.world = world; this.cities = cities; this.nearest = makeFinder(world.dots);
      this.spread = makeSpread(world.dots, this.nearest);
      this.globe.setWorld(world.dots);
      this.globe.onpick = (lat, lon) => this.pickSpot(lat, lon);
    });
  }

  /** What is large on the right: the photo with its tools, or the globe. The other one becomes the small picture. */
  lookAt(main) {
    this.main = main; $('find').dataset.main = main;
    (main === 'photo' ? $('swap') : $('find')).append($('globe'));
    $('swapName').textContent = main === 'photo' ? 'Globe' : 'Photo';
  }
  swap() { this.lookAt(this.main === 'photo' ? 'globe' : 'photo'); }

  /** Turn to a position from the photo tools. */
  showPlace(lat, lon) { this.lookAt('globe'); this.globe.marks = [{ lat, lon, key: '', strong: true }]; this.globe.flyTo(lat, lon, 4); }

  async start(url, image, facts) {
    await this.ready;
    const run = (this.run = Symbol('photo'));   // answers for an older photo are ignored
    Object.assign(this, { answers: {}, guesses: null, seen: null, share: LIKELY, out: { countries: [], spots: [] }, undo: [], near: [], shown: 5, places: [], note: '', aiNote: '', history: [], chosen: null, step: null, busy: '', facts, clicks: null, size: [image.naturalWidth, image.naturalHeight] });
    this.lookAt('photo');
    $('findPhoto').src = url;
    this.globe.reset(); this.update();
    this.go(facts.lat !== undefined ? 'gps' : 'side');
    if (facts.lat !== undefined) { this.globe.marks = [{ lat: facts.lat, lon: facts.lon, key: '', strong: true }]; this.globe.flyTo(facts.lat, facts.lon, 2.2); }
    try {
      const guesses = await this.askAI(image);
      if (this.run === run) { this.guesses = guesses; this.seen = this.spread(guesses); }
    } catch (error) { if (this.run === run) { this.guesses = []; this.aiNote = error.message; } }
    if (this.run === run) { this.update(); if (this.step === 'results') this.showResults(); }
  }

  /** The AI looks at a small copy of the photo, on this computer. */
  async askAI(image) {
    const { state } = await this.api('/api/ai');
    if (state === 'off') throw new Error('The location AI is not installed, so only your answers narrow the globe.');
    return this.api('/api/guess', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: await smallCopy(image) });
  }

  /** Recalculate the search area from the answers, the exclusions and, once they have arrived, the AI guesses. */
  update() {
    const { dots } = this.world, fit = dots.map((d) => fits(this.world, d, this.answers)), top = Math.max(...fit), glow = new Float32Array(dots.length);
    this.chance = chances(this.world, this.seen, this.answers, this.out);
    this.area = searchArea(this.chance, this.share);
    this.countries = byCountry(this.world, this.chance, this.area.dots);
    const known = this.seen || Object.keys(this.answers).length || this.undo.length, most = this.chance[this.area.dots[0]];
    if (known) for (const i of this.area.dots) glow[i] = 0.2 + 0.8 * Math.sqrt(this.chance[i] / most);
    this.globe.show(fit.map((f, i) => (this.chance[i] ? f / top : 0)), glow);
    const [size, like] = sizeText(this.area.km2, dots.length * DOT_KM2);
    $('size').replaceChildren(...(known && this.area.dots.length ? [make('b', { textContent: size }), make('span', { textContent: `still in question, ${like}` })] : []));
  }

  /** Turn the globe so that these dots fill it. */
  show(dots) { if (dots.length) { const f = frame(this.world, dots); this.globe.flyTo(f.lat, f.lon, f.zoom); } }

  /** "Not here": take a country or a spot out of the search. */
  exclude(name, change) {
    const before = { countries: [...this.out.countries], spots: [...this.out.spots] };
    change(this.out); this.undo.push({ name, before });
    this.update(); this.showResults();
  }
  undoExclude() { this.out = this.undo.pop().before; this.update(); this.showResults(); }

  go(step, back = false) {
    if (!back && this.step && this.step !== 'gps') this.history.push(this.step);
    if (!back && !this.history.length) this.history = [];
    const onGlobe = (s) => s === 'results' || s === 'narrow';
    if (onGlobe(step) !== onGlobe(this.step)) this.lookAt(onGlobe(step) ? 'globe' : 'photo');
    if (this.step === 'sun') { this.endClicks(); this.lookAt('photo'); }
    this.step = step; this.note = ''; $('find').dataset.step = step;
    if (step !== 'results' && step !== 'narrow') this.globe.marks = [];
    if (step === 'results') return this.showResults();
    this.render();
  }
  back() {
    const step = this.history.pop();
    if (!step) return;
    if (QUESTIONS.some((q) => q.id === step)) delete this.answers[step];
    if (step === 'sun') delete this.answers.sun;
    if (step === 'idea') { delete this.answers.idea; this.places = []; }
    this.update();
    if (step !== 'narrow' && step !== 'results') { this.globe.goal = { lat: this.globe.lat, lon: this.globe.lon, zoom: 1 }; this.globe.spin = true; }
    this.go(step, true);
  }

  answer(id, value) {
    if (value) this.answers[id] = value; else delete this.answers[id];
    this.update();
    this.go(STEPS[STEPS.indexOf(id) + 1]);
  }

  // ---------- the sun: only offered when the photo knows its time

  startClicks() {
    delete this.answers.sun; this.update();
    this.clicks = {}; this.note = ''; this.lookAt('photo');
    this.pick((point) => this.clicked(point), this.clicks);
    this.render();
  }
  endClicks() { this.clicks = null; this.pick(null); }
  undoClick() {
    const done = CLICKS.filter(([id]) => this.clicks[id]);
    if (!done.length) { this.endClicks(); return this.render(); }
    delete this.clicks[done.at(-1)[0]];
    this.pick((point) => this.clicked(point), this.clicks); this.render();
  }
  clicked(point) {
    this.clicks[CLICKS.find(([id]) => !this.clicks[id])[0]] = point;
    this.pick((p) => this.clicked(p), this.clicks);
    if (CLICKS.some(([id]) => !this.clicks[id])) return this.render();
    const [W, H] = this.size, focal = this.facts.focal35, clicks = this.clicks;
    const sun = measureSun(clicks, (Math.max(W, H) * (focal || 28)) / 36, W, H, !!focal);
    this.endClicks();
    if (!sun || sun.off > 25) this.note = sun ? 'These points are too close together to measure anything. Try a longer shadow.' : 'This does not fit together: the foot and the shadow must lie below the horizon.';
    else { this.answers.sun = sunAnswer(sun, this.facts.taken, this.world.zones); this.update(); this.globe.goal = { lat: this.globe.lat, lon: this.globe.lon, zoom: 1 }; this.lookAt('globe'); }
    this.render();
  }

  toggleNear(id) { this.near = this.near.includes(id) ? this.near.filter((n) => n !== id) : [...this.near, id]; this.render(); }

  /** Search the map around the chosen spot for places that have everything the user sees. */
  async lookAround(wide = false) {
    const spot = this.chosen;
    this.busy = `Searching ${wide ? 100 : 40} km around for ${this.nearText()}…`; this.places = []; this.render();
    try {
      const places = await this.api(`/api/nearby?with=${this.near.join()}&lat=${spot.lat}&lon=${spot.lon}${wide ? '&wide=1' : ''}`);
      if (spot !== this.chosen) return;
      this.places = places; this.shown = 5;
      this.note = places.length ? `${places.length === 60 ? 'The best 60' : places.length} ${places.length === 1 ? 'place' : 'places'} with ${this.nearText()}, the closest together first.` : `Nothing within ${wide ? 100 : 40} km has ${this.nearText()} close together.`;
    } catch (error) { if (spot === this.chosen) this.note = error.message; } finally { this.busy = ''; if (this.step === 'narrow') this.render(); }
  }
  nearText() {
    const names = NEARBY.filter(([id]) => this.near.includes(id)).map(([, name]) => 'a ' + name.toLowerCase());
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  }

  async useIdea(text) {
    delete this.answers.idea; this.places = [];
    if (!text.trim()) return this.go('results');
    const spot = readCoordinates(text), idea = readIdea(this.world, this.cities, text);
    if (spot) return this.open({ lat: spot[0], lon: spot[1], name: 'your position' });
    if (idea) { this.answers.idea = idea; this.update(); return this.go('results'); }
    await this.look(text, null, () => this.go('results'));
  }

  async look(text, near, done) {
    this.busy = 'Looking up the name…'; this.shown = 5; this.render();
    try {
      const at = near ? `&lat=${near.lat}&lon=${near.lon}` : '';
      this.places = await this.api(`/api/search?q=${encodeURIComponent(text)}${at}`);
      // Several places can share a name: prefer those where the search area is strongest.
      const score = (p) => this.world.dots.reduce((sum, d, i) => sum + (Math.abs(d[0] - p.lat) < 2 && kilometres(p.lat, p.lon, d[0], d[1]) < 200 ? this.chance[i] : 0), 0);
      this.places = this.places.map((p) => ({ ...p, score: score(p) })).sort((x, y) => y.score - x.score);
      this.note = this.places.length ? '' : `Nothing found for “${text}”. Try a shorter name.`;
    } catch (error) { this.places = []; this.note = error.message; }
    this.busy = '';
    if (this.places.length) done(); else this.render(text);
  }

  showResults() {
    const found = this.places.slice(0, 3);
    this.list = [...found, ...(this.guesses === null ? [] : this.countries.slice(0, found.length ? 3 : 5))];
    this.globe.marks = found.map((p, i) => ({ lat: p.lat, lon: p.lon, key: LETTERS[i], strong: i === 0 }));
    if (found.length) this.globe.flyTo(found[0].lat, found[0].lon, 2); else if (this.guesses !== null) this.show(this.area.dots);
    this.render();
  }

  /** Look closer at a country from the list. */
  pickCountry(c) {
    const best = this.world.dots[c.dots[0]], town = townNear(this.cities.filter((t) => t[3] === this.world.countries[c.id][2]), best[0], best[1]);
    this.choose({ lat: best[0], lon: best[1], title: `Somewhere in ${c.name}`, sub: town ? `Most likely around ${town[0]}, but look at the whole area.` : '', town, country: c });
    this.show(c.dots);
  }

  /** The user clicked the globe. */
  pickSpot(lat, lon) {
    if (this.busy || (this.step !== 'results' && this.step !== 'narrow') || this.guesses === null) return;
    const dot = this.world.dots[this.nearest(lat, lon)] ?? [90, 0];
    if (kilometres(lat, lon, dot[0], dot[1]) > 150) return;   // open sea
    const town = townNear(this.cities, lat, lon);
    this.choose({ lat, lon, title: `Somewhere around ${town?.[0] ?? this.world.countries[dot[2]][0]}`, town });
    this.globe.flyTo(lat, lon, Math.max(4, this.globe.zoom));
  }

  choose(spot) {
    this.chosen = spot; this.places = [];
    this.globe.marks = [{ lat: spot.lat, lon: spot.lon, key: '', strong: true }];
    if (this.step === 'narrow') { this.note = ''; this.render(); } else this.go('narrow');
  }

  notHere() {
    const { lat, lon, country, town } = this.chosen;
    this.history.pop(); this.step = $('find').dataset.step = 'results'; this.note = '';
    if (country) this.exclude(country.name, (o) => o.countries.push(country.id));
    else this.exclude(`around ${town?.[0] ?? 'this spot'}`, (o) => o.spots.push({ lat, lon, radius: 200 }));
  }

  async open(p) {
    this.busy = 'Loading the map…'; this.render();
    try { await this.openArea(p.lat, p.lon, p.name); this.busy = ''; } catch (error) { this.busy = ''; this.note = error.message; this.render(); }
  }

  // ---------- drawing the panel

  /** Returns true when the key did something, so that it is not typed into the next text field too. */
  key(k) {
    if (k === 'v') { this.swap(); return true; }
    const find = (name) => $('ask').querySelector(`[data-key="${CSS.escape(name)}"]`);
    const button = !this.busy && (find(k) ?? (k === 'esc' ? find('z') : null));
    if (button) button.click();
    return !!button;
  }

  choice(key, text, onclick, extra = '', className = 'choice') {
    return make('button', { className, onclick, data: { key: key.toLowerCase() } }, key && make('kbd', { textContent: key }), make('span', { textContent: text }), extra && make('i', { textContent: extra }));
  }
  row(key, name, detail, onclick, end = '') {
    const row = this.choice(key, '', onclick, end, 'result');
    row.children[1].append(make('b', { textContent: name }), ...(detail ? [make('small', { textContent: detail })] : []));
    return row;
  }
  small(key, text, onclick) { return this.choice(key, text, onclick, '', 'choice quiet'); }

  field(label, placeholder, empty, submit, value = '') {
    const input = make('input', { id: 'clue', placeholder, value, autocomplete: 'off' }), button = make('button', { className: 'pill main' });
    const name = () => { button.textContent = input.value.trim() ? 'Search' : empty; };
    input.oninput = name; name();
    return make('form', { className: 'field', onsubmit: (e) => { e.preventDefault(); submit(input.value); } }, make('label', { htmlFor: 'clue', textContent: label }), make('div', { className: 'row' }, input, button));
  }

  render(typed = '') {
    const step = this.step, q = QUESTIONS.find((x) => x.id === step), out = [], order = STEPS.filter((s) => s !== 'sun' || this.facts.taken);
    const title = (t, sub) => out.push(make('h2', { textContent: t }), ...(sub ? [make('p', { className: 'soft', textContent: sub })] : []));
    const options = (...c) => out.push(make('div', { className: 'choices' }, ...c));
    if (this.busy) { out.push(make('h2', { className: 'busy', textContent: this.busy })); $('ask').replaceChildren(...out); return; }
    if (order.includes(step)) out.push(make('div', { className: 'steps', ariaLabel: `Question ${order.indexOf(step) + 1} of ${order.length}` }, ...order.map((s, i) => make('i', { className: i <= order.indexOf(step) ? 'on' : '' }))));

    if (step === 'gps') {
      const t = this.facts && townNear(this.cities, this.facts.lat, this.facts.lon);
      title('This photo knows its position', t ? `The camera saved it: near ${t[0]}.` : 'The camera saved it.');
      options(this.choice('A', 'Go there', () => this.open({ ...this.facts, name: 'the saved position' })), this.small('N', 'Ignore it and find the place', () => { this.globe.reset(); this.go('side'); }));
    } else if (q) {
      title(q.ask);
      options(...q.options.map(([value, text, sample], i) => this.choice(LETTERS[i], text, () => this.answer(q.id, value), sample)), this.small('N', 'Not sure', () => this.answer(q.id, null)));
    } else if (step === 'near') {
      title('What else is around?', 'Choose everything you see or suspect. This later finds the street, not the country.');
      options(...NEARBY.map(([id, name], i) => { const b = this.choice(LETTERS[i], name, () => this.toggleNear(id)); b.setAttribute('aria-pressed', this.near.includes(id)); return b; }));
      options(this.choice('Enter', this.near.length ? 'Continue' : 'Nothing or not sure', () => this.go(this.facts.taken ? 'sun' : 'idea'), '', 'choice next'));
    } else if (step === 'sun') {
      const sun = this.answers.sun, next = this.clicks && CLICKS.find(([id]) => !this.clicks[id]), { text, offset } = this.facts.taken;
      const clock = `${text.slice(8, 10)}.${text.slice(5, 7)}.${text.slice(0, 4)}, ${text.slice(11, 16)}`;
      if (next) {
        title(next[1], next[2]);
        options(next[0] === 'level' && this.small('N', 'Not sure', () => this.clicked([0, this.size[1] / 2])), this.small('U', 'Undo', () => this.undoClick()));
      } else if (sun) {
        title(`The sun stood ${Math.round(sun.angle)}° high`, `Give or take ${Math.max(1, Math.round(sun.off))}°. The globe now shows where that was so on ${clock}${offset ? '' : ', if the camera clock showed local time'}.`);
        options(this.choice('Enter', 'Continue', () => this.go('idea'), '', 'choice next'), this.small('R', 'Measure again', () => this.startClicks()));
      } else {
        title('Do you see a clear shadow?', `The photo was taken on ${clock}. With that, the shadow of a pole, a sign or a person shows how far north or south you are.`);
        options(this.choice('A', 'Yes, measure it', () => this.startClicks()), this.small('N', 'No, or not sure', () => this.go('idea')));
      }
    } else if (step === 'idea') {
      title('Do you have any clue?');
      out.push(this.field('A country, a town, or a name you can read in the photo', 'Poland, Lyon, Ascot Premium Hotel', 'No idea', (t) => this.useIdea(t), typed));
    } else if (step === 'results') {
      if (this.guesses === null && !this.places.length) title('Comparing the scenery…', 'The first photo after starting the app takes longer.');
      else {
        const found = this.places.length, more = this.countries.length - (this.list.length - Math.min(3, found));
        if (found) title('Is it one of these places?');
        else if (this.list.length) title('It is probably in this area', 'Click the globe where you want to look, or choose a country.');
        else title('Nothing is left', 'You have ruled out every place. Undo one of them.');
        if (this.aiNote) out.push(make('p', { className: 'soft', textContent: this.aiNote }));
        out.push(make('div', { className: 'results' }, ...this.list.map((p, i) => {
          if (i < found) return this.row(LETTERS[i], p.name, p.detail, () => this.open(p));
          const row = this.row(LETTERS[i], p.name, '', () => this.pickCountry(p), p.p < 0.01 ? '< 1%' : `${Math.round(p.p * 100)}%`);
          const no = make('button', { className: 'no', textContent: 'Not here', title: `Shift + ${LETTERS[i]}`, ariaLabel: `Not in ${p.name}`, onclick: () => this.exclude(p.name, (o) => o.countries.push(p.id)), data: { key: `shift+${LETTERS[i].toLowerCase()}` } });
          return make('div', { className: 'pair' }, row, no);
        })));
        if (more > 0 && this.guesses !== null) out.push(make('p', { className: 'soft', textContent: `and ${more} more ${more === 1 ? 'country' : 'countries'} on the globe` }));
        const wide = this.share === WIDE;
        options(this.small('P', 'Enter a clue', () => this.go('idea')),
          this.small('W', wide ? 'Show the likely area' : 'Show a wider area', () => { this.share = wide ? LIKELY : WIDE; this.update(); this.showResults(); }),
          this.undo.length && this.small('U', `Undo: not ${this.undo.at(-1).name}`, () => this.undoExclude()),
          this.history.length && this.small('Z', 'Back', () => this.back()));
      }
    } else if (step === 'narrow') {
      const { title: name, sub, town, country } = this.chosen;
      title(name, `${sub ?? ''} ${this.near.length ? 'Your surroundings or a name from the photo can find the street.' : 'A name from the photo finds the street.'}`.trim());
      if (this.near.length) options(this.choice('S', `Find ${this.nearText()} close together`, () => this.lookAround(), '', 'choice next'), this.small('X', 'Search 100 km around', () => this.lookAround(true)));
      out.push(this.field('Shop, street, hotel or station', 'Type a name you can read', 'Search', (t) => t.trim() && this.look(t, country ? null : this.chosen, () => this.render(t)), typed));
      if (this.places.length) out.push(make('div', { className: 'results' }, ...this.places.slice(0, this.shown).map((p, i) => this.row(LETTERS[i] ?? '', p.name, p.detail, () => this.open(p)))));
      options(this.places.length > this.shown && this.small('M', 'Show more', () => { this.shown += 5; this.render(); }), town && this.small('', `Show the centre of ${town[0]}`, () => this.open({ lat: town[1], lon: town[2], name: town[0] })), this.small('', 'Not here', () => this.notHere()));
    }
    if (this.note) out.push(make('p', { className: 'problem', role: 'alert', textContent: this.note }));
    if (this.history.length && !out.some((e) => e.querySelector('[data-key=z]'))) out.push(this.small(step === 'idea' || step === 'narrow' ? 'Esc' : 'Z', 'Back', () => this.back()));
    $('ask').replaceChildren(...out);
    if (step === 'idea' || (step === 'narrow' && !this.places.length && !this.near.length)) $('clue').focus();
  }
}
