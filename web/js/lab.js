// The photo workbench: a large photo to zoom into, and tools that show what the eye misses.
// The set of tools follows Forensically (29a.ch); the code here is our own.
import { fitCanvas } from './map.js';
import { enhance } from './forensics.js';
import { readPhotoFile, strings } from './metadata.js';

const $ = (id) => document.getElementById(id);
const make = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children.filter((c) => c)); return e; };
const range = (key, label, min, max, step, value, unit = '') => ({ key, label, type: 'range', min, max, step, value, unit });
const pick = (key, label, value, choices) => ({ key, label, type: 'select', value, choices });
const check = (key, label, value = false) => ({ key, label, type: 'checkbox', value });
const OPACITY = range('opacity', 'Strength of the layer', 0, 1, 0.05, 1);
const CONTRAST = (value) => pick('enhancement', 'Contrast', value, [['none', 'as it is'], ['contrast', 'stretched'], ['channels', 'stretched per colour'], ['equalize', 'as strong as possible']]);

const TOOLS = [
  { id: 'photo', name: 'Photo', help: 'Scroll to zoom, drag to move, double-click to see everything.', options: [] },
  { id: 'magnifier', name: 'Magnifier', help: 'Move the mouse over the photo to read signs, number plates and dark corners.', options: [range('zoom', 'Zoom', 1, 16, 1, 4, '×'), CONTRAST('contrast'), check('whole', 'Contrast on the whole photo')] },
  { id: 'clone', name: 'Clone detection', help: 'Turquoise areas appear twice, joined by a line. Windows, tiles and fences repeat naturally, so they show up as well.', options: [range('similarity', 'How alike', 0, 1, 0.05, 0.75), range('detail', 'Least detail', 1, 30, 1, 6), range('cluster', 'Least size', 10, 400, 10, 60), pick('size', 'Search size', '1000', [['500', 'fast'], ['1000', 'fine']]), OPACITY] },
  { id: 'ela', name: 'Error level', help: 'Saves the photo again and shows what changed. A part that is much brighter than similar parts may have been added later. Edges are always bright.', options: [range('quality', 'JPEG quality', 40, 99, 1, 90), range('scale', 'Brightness', 1, 60, 1, 20), OPACITY] },
  { id: 'noise', name: 'Noise', help: 'Removes the picture and keeps the grain. Smooth patches can mean that somebody retouched them.', options: [range('amplitude', 'Brightness', 1, 40, 1, 10), check('equalize', 'Strongest contrast'), OPACITY] },
  { id: 'sweep', name: 'Level sweep', help: 'Shows only a narrow slice of brightness. Drag the slider to find things hidden in shadows or in the sky.', options: [range('position', 'Brightness', 0, 1, 0.01, 0.15), range('width', 'Width', 2, 128, 2, 32), OPACITY] },
  { id: 'gradient', name: 'Light direction', help: 'Colours show where the brightness changes (luminance gradient). Surfaces lit by the same light have similar colours.', options: [range('strength', 'Strength', 1, 30, 1, 6), OPACITY] },
  { id: 'pca', name: 'PCA', help: 'Sorts the colours by how much they vary. Component 3 often shows faint details and compression marks.', options: [pick('component', 'Component', '3', [['1', '1 (most)'], ['2', '2'], ['3', '3 (least)']]), pick('mode', 'Show', 'projection', [['projection', 'projection'], ['difference', 'difference'], ['distance', 'distance'], ['component', 'component']]), CONTRAST('contrast'), check('linear', 'Linear light'), check('invert', 'Invert'), OPACITY] },
  { id: 'meta', name: 'Metadata', facts: true, help: 'What the camera and other programs wrote into the file. Anyone can change it.' },
  { id: 'geo', name: 'Geo tags', facts: true, help: 'The position saved by the camera.' },
  { id: 'thumb', name: 'Hidden preview', facts: true, help: 'Some files carry a small preview. If it differs from the photo, the photo was edited afterwards.', options: [OPACITY, check('differences', 'Show differences')] },
  { id: 'c2pa', name: 'Credentials', facts: true, help: 'A signed editing history (C2PA), if the file has one.' },
  { id: 'jpeg', name: 'JPEG', facts: true, help: 'How the file was saved. An unusual table or several savings can point to editing.' },
  { id: 'strings', name: 'Text in file', facts: true, help: 'Readable text anywhere in the file, such as program names.', options: [range('least', 'Shortest text', 4, 40, 1, 10)] },
];

export class Lab {
  /** `showPlace(lat, lon)` marks a position on the globe. */
  constructor(showPlace) {
    this.showPlace = showPlace;
    this.canvas = $('bench'); this.view = null; this.mouse = null;
    this.settings = Object.fromEntries(TOOLS.map((t) => [t.id, Object.fromEntries((t.options ?? []).map((o) => [o.key, o.value]))]));
    this.lens = document.createElement('canvas');
    $('tools').append(...TOOLS.map((t, i) => make('button', { className: 'tool', id: 'tool-' + t.id, onclick: () => this.use(t.id) }, i < 10 && make('kbd', { textContent: i }), t.name)));
    const c = this.canvas, at = (e) => [e.offsetX, e.offsetY];
    c.onpointerdown = (e) => { this.drag = this.pressed = at(e); c.setPointerCapture(e.pointerId); };
    c.onpointermove = (e) => {
      this.mouse = at(e);
      if (this.drag) { this.view.x += this.mouse[0] - this.drag[0]; this.view.y += this.mouse[1] - this.drag[1]; this.view.free = true; this.drag = this.mouse; }
      this.dirty = true;
    };
    c.onpointerup = (e) => {
      const [x, y] = at(e), v = this.view, u = (x - v.x) / v.s, t = (y - v.y) / v.s;
      this.drag = null;
      if (this.picking && this.pressed && Math.hypot(x - this.pressed[0], y - this.pressed[1]) < 5 && u >= 0 && t >= 0 && u <= this.W && t <= this.H) this.picking([u, t]);
    };
    c.onpointercancel = () => { this.drag = null; };
    c.onpointerleave = () => { this.mouse = null; this.dirty = true; };
    c.ondblclick = () => { if (this.picking) return; this.view.free = false; this.dirty = true; };
    c.onwheel = (e) => {
      e.preventDefault();
      const v = this.view, [x, y] = at(e), s = Math.max(this.fitScale * 0.5, Math.min(40, v.s * Math.exp(-e.deltaY * 0.0016)));
      v.x = x - ((x - v.x) * s) / v.s; v.y = y - ((y - v.y) * s) / v.s; v.s = s; v.free = true; this.dirty = true;
    };
  }

  /** Start with a new photo. `image` is the loaded picture, `buffer` the bytes of the file. */
  async open(file, image, buffer) {
    this.worker?.terminate();   // also stops work on the previous photo
    this.worker = new Worker(new URL('lab-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => this.arrived(data);
    this.worker.onerror = () => this.arrived({ id: this.job, error: 'This tool could not start.' });
    Object.assign(this, { file, image, bytes: new Uint8Array(buffer), W: image.naturalWidth, H: image.naturalHeight, view: { x: 0, y: 0, s: 1, free: false }, layer: null, links: null, preview: null, picking: null, clicks: {}, job: 0, ready: false, running: false, waiting: false });
    try { this.facts = readPhotoFile(this.bytes); } catch { this.facts = { kind: 'unknown', groups: [], position: null, thumb: null, jpeg: null, credentials: null }; }
    this.settings.ela.quality = Math.max(40, Math.min(99, this.facts.jpeg?.quality ?? 90));   // compare like with like
    this.use('photo');
    const worker = this.worker, bitmap = await createImageBitmap(image);
    if (worker === this.worker) { worker.postMessage({ bitmap }, [bitmap]); this.ready = true; this.compute(); } else bitmap.close();
  }

  key(k) {
    const t = /^\d$/.test(k) && TOOLS[Number(k)];
    if (t) this.use(t.id);
    return !!t;
  }

  use(id) {
    this.tool = TOOLS.find((t) => t.id === id);
    this.layer?.close?.(); this.layer = null; this.links = null; this.note('');
    for (const t of TOOLS) $('tool-' + t.id).setAttribute('aria-pressed', t.id === id);
    $('lab').classList.toggle('reading', !!this.tool.facts);
    $('toolHelp').replaceChildren(make('b', { textContent: this.tool.name }), ' ' + this.tool.help);
    $('settings').replaceChildren(...(this.tool.options ?? []).map((o) => this.control(o)));
    if (this.tool.facts) this.showFacts(); else this.compute();
    this.dirty = true;
  }

  control(o) {
    const set = this.settings[this.tool.id], changed = () => {
      this.dirty = true;
      if (this.tool.id === 'strings') this.showFacts();
      else if (this.tool.id === 'thumb') this.comparePreview();
      else if (!['opacity', 'zoom'].includes(o.key)) this.compute();
    };
    if (o.type === 'select') {
      const s = make('select', { onchange: () => { set[o.key] = s.value; changed(); } }, ...o.choices.map(([value, textContent]) => make('option', { value, textContent })));
      s.value = set[o.key];
      return make('label', {}, o.label, s);
    }
    if (o.type === 'checkbox') {
      const c = make('input', { type: 'checkbox', checked: set[o.key], onchange: () => { set[o.key] = c.checked; changed(); } });
      return make('label', {}, c, o.label);
    }
    const value = make('output', { textContent: set[o.key] + (o.unit ?? '') });
    const r = make('input', { type: 'range', min: o.min, max: o.max, step: o.step, oninput: () => { set[o.key] = Number(r.value); value.textContent = r.value + (o.unit ?? ''); changed(); } });
    r.value = set[o.key];
    return make('label', {}, o.label, r, value);
  }

  note(text) { $('labNote').textContent = text; }

  // ---------- background work: one job at a time, and only the newest settings wait

  compute() {
    const id = this.tool.id, o = this.settings[id];
    if (id === 'photo' || this.tool.facts) return;
    if (id === 'magnifier' && !o.whole) { this.layer?.close(); this.layer = null; this.note(''); return; }
    this.note('Calculating…');
    if (!this.ready || this.running) { this.waiting = true; return; }
    this.running = true; this.waiting = false;
    this.jobTool = id;
    this.worker.postMessage({ id: ++this.job, tool: id, options: { ...o } });
  }
  arrived({ id, layer, links, error }) {
    if (id !== this.job) { layer?.close(); return; }
    this.running = false;
    if (this.jobTool === this.tool.id && !(this.tool.id === 'magnifier' && !this.settings.magnifier.whole)) {
      this.layer?.close(); this.layer = layer ?? null; this.links = links; this.dirty = true;
      this.note(error ? `This did not work: ${error}` : links ? (links.length ? `${links.length} repeated ${links.length === 1 ? 'region' : 'regions'}` : 'No repeated regions found') : '');
    } else layer?.close();
    if (this.waiting) { this.waiting = false; this.compute(); }
  }

  // ---------- facts about the file

  showFacts() {
    const f = this.facts, id = this.tool.id, out = [], none = (t) => out.push(make('p', { className: 'soft', textContent: t }));
    const table = (name, rows) => out.push(make('h3', { textContent: name }), make('dl', {}, ...rows.flatMap(([k, v]) => [make('dt', { textContent: k }), make('dd', { textContent: v })])));
    if (id === 'meta') {
      table('File', [['Name', this.file.name], ['Type', f.kind], ['Size', `${(this.file.size / 1e6).toFixed(2)} MB`], ['Pixels', `${this.W} × ${this.H}`], ['Saved on this computer', new Date(this.file.lastModified).toLocaleString('en-GB')]]);
      for (const g of f.groups) table(g.name, g.rows);
      if (!f.groups.length) none('The file holds no camera data. Messengers and social networks usually remove it.');
    } else if (id === 'geo') {
      const p = f.position;
      if (!p) none('No position is saved in this file.');
      else {
        table('Saved position', [['Latitude', p.lat.toFixed(6)], ['Longitude', p.lon.toFixed(6)], ...(Number.isFinite(p.altitude) ? [['Altitude', `${p.altitude.toFixed(0)} m`]] : []), ...(Number.isFinite(p.heading) ? [['View direction', `${p.heading.toFixed(0)}°`]] : []), ...(Number.isFinite(p.error) ? [['Accuracy', `${p.error.toFixed(0)} m`]] : [])]);
        out.push(make('button', { className: 'pill', textContent: 'Show on the globe', onclick: () => this.showPlace(p.lat, p.lon) }));
      }
    } else if (id === 'thumb') {
      if (!f.thumb) none('This file has no hidden preview.');
      else {
        const url = URL.createObjectURL(new Blob([f.thumb], { type: 'image/jpeg' })), img = make('img', { src: url, alt: 'Hidden preview' }), photo = this.image;
        img.decode().then(() => { if (this.tool.id === 'thumb' && photo === this.image) { this.preview = this.upright(img); this.comparePreview(); } }).catch(() => { this.preview = null; this.note('The preview is damaged.'); });
        out.push(img, make('p', { className: 'soft', textContent: 'The preview also lies over the photo. Lower the strength of the layer to compare them.' }));
      }
    } else if (id === 'c2pa') {
      const c = f.credentials;
      if (!c) none('This file has no Content Credentials. Most photos have none, so this proves nothing.');
      else {
        none('Found. This app does not check the signature, so treat it as a claim and not as proof.');
        table('Contents', [['Size', `${c.bytes.toLocaleString('en')} bytes`], ['Entries', c.labels.join(', ') || 'none recognised']]);
        out.push(make('h3', { textContent: 'Readable text' }), make('pre', { textContent: c.lines.join('\n') }));
      }
    } else if (id === 'jpeg') {
      const j = f.jpeg;
      if (!j) none(`This is not a JPEG file (${f.kind}).`);
      else {
        table('Saving', [['Kind', j.kind ?? 'unknown'], ['Colour', j.sampling ?? 'unknown'], ['Quality', j.quality ? (j.exact ? `${j.quality}, with the usual table` : `about ${j.quality}, with the program's own table`) : 'unknown'], ['Data after the end', j.after ? `${j.after.toLocaleString('en')} bytes` : 'none']]);
        if (j.comments.length) out.push(make('h3', { textContent: 'Comments' }), make('pre', { textContent: j.comments.join('\n') }));
        for (const t of j.tables) out.push(make('h3', { textContent: `Quantisation table ${t.id}` }), make('pre', { className: 'grid', textContent: Array.from({ length: 8 }, (_, r) => t.table.slice(r * 8, r * 8 + 8).map((x) => String(x).padStart(4)).join('')).join('\n') }));
        table('Parts of the file', j.parts.slice(0, 80).map((p) => [`at ${p.at.toLocaleString('en')}`, `${p.name}, ${(p.length ?? p.body.length).toLocaleString('en')} bytes`]));
      }
    } else if (id === 'strings') {
      const list = strings(this.bytes, this.settings.strings.least);
      this.note(`${list.length.toLocaleString('en')}${list.length === 3000 ? ' or more' : ''} pieces of text`);
      out.push(make('pre', { textContent: list.join('\n') || 'No text of this length.' }));
    }
    $('facts').replaceChildren(...out);
  }

  /** The preview is stored as the sensor saw it; turn it like the photo. */
  upright(img) {
    const turn = this.facts.turn, side = turn >= 5, c = make('canvas', { width: side ? img.naturalHeight : img.naturalWidth, height: side ? img.naturalWidth : img.naturalHeight }), g = c.getContext('2d');
    g.translate(c.width / 2, c.height / 2);
    g.rotate(({ 3: 2, 4: 2, 5: 1, 6: 1, 7: 3, 8: 3 }[turn] ?? 0) * (Math.PI / 2));
    if ([2, 4, 5, 7].includes(turn)) g.scale([5, 7].includes(turn) ? 1 : -1, [5, 7].includes(turn) ? -1 : 1);
    g.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    return c;
  }
  comparePreview() {
    if (!this.preview) return;
    const c = make('canvas', { width: this.preview.width, height: this.preview.height }), g = c.getContext('2d');
    g.drawImage(this.preview, 0, 0);
    if (this.settings.thumb.differences) { g.globalCompositeOperation = 'difference'; g.imageSmoothingQuality = 'high'; g.drawImage(this.image, 0, 0, c.width, c.height); }
    this.layer = c; this.dirty = true;
  }

  // ---------- drawing

  draw() {
    if (!this.view || (!this.dirty && this.size === `${this.canvas.clientWidth}x${this.canvas.clientHeight}`)) return;
    const [c, w, h] = fitCanvas(this.canvas), v = this.view, s = this.settings[this.tool.id];
    if (!w || !h) return;
    this.dirty = false; this.size = `${w}x${h}`;
    this.fitScale = Math.min((w - 32) / this.W, (h - 32) / this.H);
    if (!v.free) Object.assign(v, { s: this.fitScale, x: (w - this.W * this.fitScale) / 2, y: (h - this.H * this.fitScale) / 2 });
    c.imageSmoothingEnabled = v.s < 3; c.imageSmoothingQuality = 'high';   // show real pixels when close
    c.drawImage(this.image, v.x, v.y, this.W * v.s, this.H * v.s);
    if (this.layer) {
      if (this.tool.id === 'clone') { c.fillStyle = 'rgb(0 0 0 / .55)'; c.fillRect(v.x, v.y, this.W * v.s, this.H * v.s); }
      c.globalAlpha = s.opacity ?? 1; c.drawImage(this.layer, v.x, v.y, this.W * v.s, this.H * v.s); c.globalAlpha = 1;
    }
    if (this.links?.length) {
      c.strokeStyle = '#f5f5f3'; c.lineWidth = 1.5; c.beginPath();
      for (const { from, to } of this.links) { c.moveTo(v.x + from[0] * this.W * v.s, v.y + from[1] * this.H * v.s); c.lineTo(v.x + to[0] * this.W * v.s, v.y + to[1] * this.H * v.s); }
      c.stroke();
    }
    this.drawShadow(c, v);
    if (this.tool.id === 'magnifier' && this.mouse && !this.drag) this.drawLens(c, s);
  }

  /** The sun step: call `picking(point)` for every click on the photo. null ends it. `clicks` holds the points to draw. */
  pick(picking, clicks = {}) { this.picking = picking; this.clicks = clicks; this.canvas.style.cursor = picking ? 'crosshair' : ''; this.dirty = true; }
  drawShadow(c, v) {
    const { foot, top, tip, level } = this.clicks, to = ([u, t]) => [v.x + u * v.s, v.y + t * v.s];
    const line = (a, b, dash = []) => { for (const [colour, width] of [['#000', 6], ['#2fe3d3', 2.5]]) { c.strokeStyle = colour; c.lineWidth = width; c.setLineDash(dash); c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.stroke(); } c.setLineDash([]); };
    if (foot && top) line(to(foot), to(top));
    if (foot && tip) line(to(foot), to(tip), [8, 6]);
    if (level) line(to([0, level[1]]), to([this.W, level[1]]), [2, 8]);
    for (const p of [foot, top, tip]) if (p) { c.beginPath(); c.arc(...to(p), 6, 0, 7); c.fillStyle = '#f5f5f3'; c.fill(); c.strokeStyle = '#000'; c.lineWidth = 2; c.stroke(); }
  }

  /** `zoom` compares with what is on the screen, so the lens always enlarges. */
  drawLens(c, { zoom, enhancement }) {
    const R = 150, v = this.view, [mx, my] = this.mouse, scale = v.s * zoom, n = Math.max(2, Math.ceil((2 * R) / scale));
    const u = (mx - v.x) / v.s, t = (my - v.y) / v.s;
    if (u < 0 || t < 0 || u > this.W || t > this.H) return;
    const x0 = Math.floor(u - n / 2), y0 = Math.floor(t - n / 2), px = Math.min(n, 2 * R), lens = this.lens;
    lens.width = lens.height = px;
    const g = lens.getContext('2d', { willReadFrequently: true });
    g.drawImage(this.image, x0, y0, n, n, 0, 0, px, px);
    const data = g.getImageData(0, 0, px, px); enhance(data.data, enhancement); g.putImageData(data, 0, 0);
    c.save(); c.beginPath(); c.arc(mx, my, R, 0, 7); c.fillStyle = '#000'; c.fill(); c.clip();
    c.imageSmoothingEnabled = scale < 3;
    c.drawImage(lens, mx - (u - x0) * scale, my - (t - y0) * scale, n * scale, n * scale);
    c.restore(); c.strokeStyle = '#2fe3d3'; c.lineWidth = 2.5; c.beginPath(); c.arc(mx, my, R, 0, 7); c.stroke();
  }
}
