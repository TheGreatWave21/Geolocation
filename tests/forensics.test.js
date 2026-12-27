import test from 'node:test';
import assert from 'node:assert/strict';
import { enhance, difference, noise, sweep, gradient, mainAxes, pca, clones } from '../web/js/forensics.js';

/** A picture from a function of x and y. */
const image = (w, h, f) => { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = f(x, y), i = (y * w + x) * 4; d.set(Array.isArray(v) ? v : [v, v, v], i); d[i + 3] = 255; } return d; };
let seed = 1;
const random = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
/** Random but smooth, like a real texture. */
function texture(w, h) {
  const g = Array.from({ length: 60 }, () => Array.from({ length: 60 }, () => random() * 255)), at = (v) => [Math.floor(v / 6), (v % 6) / 6];
  return image(w, h, (x, y) => { const [i, a] = at(x), [j, b] = at(y); return (g[j][i] * (1 - a) + g[j][i + 1] * a) * (1 - b) + (g[j + 1][i] * (1 - a) + g[j + 1][i + 1] * a) * b; });
}
const px = (d, w, x, y) => [...d.slice((y * w + x) * 4, (y * w + x) * 4 + 3)];

test('contrast stretching uses the full range', () => {
  for (const mode of ['contrast', 'channels', 'equalize']) {
    const d = enhance(image(100, 100, (x) => 100 + x / 5), mode);
    assert.ok(Math.min(...d.filter((_, i) => i % 4 === 0)) <= 5 && Math.max(...d) === 255, mode);
  }
  assert.deepEqual(px(enhance(image(4, 4, () => 77), 'none'), 4, 1, 1), [77, 77, 77]);
});
test('error level shows exactly the changed pixel', () => {
  const a = image(8, 8, () => 100), b = image(8, 8, (x, y) => (x === 3 && y === 4 ? 105 : 100)), d = difference(a, b, 10);
  assert.deepEqual(px(d, 8, 3, 4), [50, 50, 50]);
  assert.deepEqual(px(d, 8, 0, 0), [0, 0, 0]);
});
test('noise keeps a speck and removes flat ground and straight edges', () => {
  const d = noise(image(20, 20, (x, y) => (x === 5 && y === 5 ? 110 : x > 10 ? 200 : 100)), 20, 20, { amplitude: 5, equalize: false });
  assert.deepEqual(px(d, 20, 5, 5), [50, 50, 50]);
  assert.deepEqual(px(d, 20, 11, 9), [0, 0, 0]);
});
test('the level sweep stretches the chosen slice', () => {
  const d = sweep(image(256, 1, (x) => x), { position: 0.5, width: 32 });
  assert.equal(d[100 * 4], 0); assert.equal(d[160 * 4], 255); assert.ok(Math.abs(d[127 * 4] - 124) < 6);
});
test('light direction separates sideways from up and down', () => {
  const side = px(gradient(image(20, 20, (x) => x * 5), 20, 20, { strength: 5 }), 20, 10, 10), down = px(gradient(image(20, 20, (x, y) => y * 5), 20, 20, { strength: 5 }), 20, 10, 10);
  assert.deepEqual(side, [153, 128, 25]); assert.deepEqual(down, [128, 153, 25]);
});
test('main axes solve the matrix', () => {
  const m = [[4, 1, 0.5], [1, 3, 0.2], [0.5, 0.2, 1]], axes = mainAxes(m);
  for (const { spread, axis } of axes) for (let r = 0; r < 3; r++) assert.ok(Math.abs(m[r].reduce((s, x, c) => s + x * axis[c], 0) - spread * axis[r]) < 1e-9);
  assert.ok(axes[0].spread > axes[1].spread && axes[1].spread > axes[2].spread);
});
test('PCA: the last component reveals a faint colour difference', () => {
  const d = image(60, 60, (x, y) => { const v = 60 + ((x * 7 + y * 13) % 120), hidden = x > 20 && x < 40 && y > 20 && y < 40; return [v, v, v + (hidden ? 3 : 0)]; });
  const out = pca(d, { component: 2, mode: 'projection', linear: false, invert: false, enhancement: 'contrast' });
  assert.ok(Math.abs(px(out, 60, 30, 30)[0] - px(out, 60, 5, 5)[0]) > 150);
});
test('clone detection finds a copied patch and stays quiet without one', () => {
  const w = 320, h = 240, set = { similarity: 0.75, detail: 6, cluster: 60 }, clean = texture(w, h), d = clean.slice();
  assert.equal(clones(clean, w, h, set).links.length, 0);
  for (let y = 0; y < 50; y++) for (let x = 0; x < 60; x++) for (let c = 0; c < 3; c++) d[((150 + y) * w + 220 + x) * 4 + c] = clean[((40 + y) * w + 50 + x) * 4 + c] + Math.round(random() * 2 - 1);
  // The same patch, moved by half a pixel as scaling does it.
  const half = clean.slice();
  for (let y = 0; y < 50; y++) for (let x = 0; x < 60; x++) for (let c = 0; c < 3; c++) { const i = ((40 + y) * w + 50 + x) * 4 + c; half[((150 + y) * w + 220 + x) * 4 + c] = (clean[i] + clean[i + 4]) / 2; }
  assert.ok(clones(half, w, h, set).links.some((l) => Math.abs((l.to[0] - l.from[0]) * w - 170) < 2));
  const { links, layer } = clones(d, w, h, set);
  assert.equal(Math.round((links[0].to[0] - links[0].from[0]) * w), 170);
  assert.equal(Math.round((links[0].to[1] - links[0].from[1]) * h), 110);
  assert.ok(layer[(65 * w + 80) * 4 + 3] > 0 && layer[(175 * w + 250) * 4 + 3] > 0 && layer[(200 * w + 20) * 4 + 3] === 0);
});
