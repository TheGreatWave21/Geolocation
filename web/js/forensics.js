// Image maths for the photo tools. Pixels are [r, g, b, a, r, g, b, a, ...] as in a canvas.
// No browser code, so Node can test it.

const luma = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** Stretch the contrast in place. `mode`: none, equalize, contrast (all channels alike) or channels. */
export function enhance(d, mode) {
  if (mode === 'none') return d;
  const tables = [];
  for (const c of mode === 'channels' ? [0, 1, 2] : [-1]) {
    const count = new Uint32Array(256), n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) count[c < 0 ? Math.round(luma(d, i)) : d[i + c]]++;
    const table = new Uint8ClampedArray(256);
    if (mode === 'equalize') {   // give every brightness the same share of the range
      let sum = 0; const first = count.find((x) => x) ?? 0;
      for (let v = 0; v < 256; v++) { sum += count[v]; table[v] = (255 * (sum - first)) / Math.max(1, n - first); }
    } else {                     // the darkest and brightest 0.5% may clip
      let lo = 0, hi = 255, a = 0, b = 0;
      while (lo < 255 && (a += count[lo]) < n * 0.005) lo++;
      while (hi > 0 && (b += count[hi]) < n * 0.005) hi--;
      for (let v = 0; v < 256; v++) table[v] = ((v - lo) * 255) / Math.max(1, hi - lo);
    }
    tables.push(table);
  }
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = (tables[c] ?? tables[0])[d[i + c]];
  return d;
}

/** Error level analysis: how much every pixel changes when the photo is saved as a JPEG again. */
export function difference(a, b, scale) {
  const out = new Uint8ClampedArray(a.length);
  for (let i = 0; i < a.length; i += 4) {
    for (let c = 0; c < 3; c++) out[i + c] = Math.abs(a[i + c] - b[i + c]) * scale;
    out[i + 3] = 255;
  }
  return out;
}

const middle = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));

/** Remove the picture and keep the noise: the photo minus its median-smoothed copy. */
export function noise(d, w, h, { amplitude, equalize }) {
  const rows = new Uint8ClampedArray(d.length), out = new Uint8ClampedArray(d.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, l = x ? i - 4 : i, r = x < w - 1 ? i + 4 : i;
    for (let c = 0; c < 3; c++) rows[i + c] = middle(d[l + c], d[i + c], d[r + c]);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, u = y ? i - w * 4 : i, b = y < h - 1 ? i + w * 4 : i;
    for (let c = 0; c < 3; c++) out[i + c] = Math.abs(d[i + c] - middle(rows[u + c], rows[i + c], rows[b + c])) * (equalize ? 1 : amplitude);
    out[i + 3] = 255;
  }
  return equalize ? enhance(out, 'equalize') : out;
}

/** Stretch a narrow slice of brightness over the whole range. */
export function sweep(d, { position, width }) {
  const table = new Uint8ClampedArray(256), low = position * 255 - width / 2, out = new Uint8ClampedArray(d.length);
  for (let v = 0; v < 256; v++) table[v] = ((v - low) * 255) / width;
  for (let i = 0; i < d.length; i += 4) { out[i] = table[d[i]]; out[i + 1] = table[d[i + 1]]; out[i + 2] = table[d[i + 2]]; out[i + 3] = 255; }
  return out;
}

/** Colour shows in which direction the brightness changes: red sideways, green up and down, blue how strongly. */
export function gradient(d, w, h, { strength }) {
  const g = new Float32Array(w * h), out = new Uint8ClampedArray(d.length);
  for (let i = 0; i < g.length; i++) g[i] = luma(d, i * 4);
  for (let y = 0; y < h; y++) {
    const u = Math.max(0, y - 1) * w, m = y * w, b = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) {
      const l = Math.max(0, x - 1), r = Math.min(w - 1, x + 1), i = (m + x) * 4;
      const gx = (g[u + r] + 2 * g[m + r] + g[b + r] - g[u + l] - 2 * g[m + l] - g[b + l]) / 8;
      const gy = (g[b + l] + 2 * g[b + x] + g[b + r] - g[u + l] - 2 * g[u + x] - g[u + r]) / 8;
      out[i] = 128 + gx * strength; out[i + 1] = 128 + gy * strength; out[i + 2] = Math.hypot(gx, gy) * strength; out[i + 3] = 255;
    }
  }
  return out;
}

/** Main directions of a symmetric 3x3 matrix, largest first (Jacobi's method: rotate until it is diagonal). */
export function mainAxes(m) {
  const a = m.map((r) => [...r]), v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let round = 0; round < 30; round++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(a[p][q]) < 1e-12) continue;
    const t = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]), c = Math.cos(t), s = Math.sin(t);
    for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y; }
  }
  return [0, 1, 2].map((i) => ({ spread: Math.max(0, a[i][i]), axis: [v[0][i], v[1][i], v[2][i]] })).sort((x, y) => y.spread - x.spread);
}

/** Principal component analysis: look at the colours along the directions in which this photo varies. */
export function pca(d, { component, mode, linear, invert, enhancement }) {
  const lin = Float32Array.from({ length: 256 }, (_, v) => (linear ? 255 * (v / 255) ** 2.2 : v)), n = d.length / 4;
  const mean = [0, 0, 0], cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], out = new Uint8ClampedArray(d.length);
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) mean[c] += lin[d[i + c]] / n;
  for (let i = 0; i < d.length; i += 4) {
    const r = lin[d[i]] - mean[0], g = lin[d[i + 1]] - mean[1], b = lin[d[i + 2]] - mean[2];
    cov[0][0] += r * r; cov[0][1] += r * g; cov[0][2] += r * b; cov[1][1] += g * g; cov[1][2] += g * b; cov[2][2] += b * b;
  }
  cov[1][0] = cov[0][1]; cov[2][0] = cov[0][2]; cov[2][1] = cov[1][2];
  const all = mainAxes(cov.map((r) => r.map((x) => x / n))), { axis, spread } = all[component - 1];
  const rest = all.reduce((s, x) => s + x.spread, 0) - spread, k = 127 / (3 * Math.sqrt(spread) + 1e-6), kr = 255 / (4 * Math.sqrt(Math.max(rest, 0)) + 1e-6);
  for (let i = 0; i < d.length; i += 4) {
    const r = lin[d[i]] - mean[0], g = lin[d[i + 1]] - mean[1], b = lin[d[i + 2]] - mean[2], p = r * axis[0] + g * axis[1] + b * axis[2];
    const e = [r - p * axis[0], g - p * axis[1], b - p * axis[2]], far = Math.hypot(...e) * kr;
    for (let c = 0; c < 3; c++) {
      const x = mode === 'projection' ? 128 + p * k : mode === 'difference' ? 128 + e[c] * (kr / 2) : mode === 'distance' ? far : mean[c] + p * axis[c];
      out[i + c] = invert ? 255 - x : x;
    }
    out[i + 3] = 255;
  }
  return enhance(out, enhancement);
}

/**
 * Clone detection: find regions that appear twice, even after scaling and saving again.
 * 1. Describe every 16x16 block by 16 averages. Skip plain blocks and straight edges, which match everywhere.
 * 2. Look for twins: blocks whose rounded averages agree in 6 of the 16 places are compared in full.
 *    Five rounds with different places make up for averages that were rounded in different directions.
 * 3. A real copy moves a whole patch by the same distance. Count the distances and keep only dense patches.
 * Needs at most 2^20 pixels.
 */
export function clones(d, w, h, { similarity, detail, cluster }) {
  const B = 16, step = 4 + (1 - similarity) * 24, W = w + 1, sum = new Float64Array(W * (h + 1)), cells = new Float32Array(w * h * 16), power = new Float32Array(w * h), use = [];
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) { row += luma(d, (y * w + x) * 4); sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row; }
  for (let y = 0; y + B <= h; y++) for (let x = 0; x + B <= w; x++) {
    const p = y * w + x, o = p * 16; let mean = 0, vary = 0, xx = 0, yy = 0, xy = 0;
    for (let k = 0; k < 16; k++) {
      const a = (y + (k >> 2) * 4) * W + x + (k & 3) * 4;
      cells[o + k] = (sum[a + 4 * W + 4] - sum[a + 4 * W] - sum[a + 4] + sum[a]) / 16; mean += cells[o + k] / 16;
    }
    for (let k = 0; k < 16; k++) { cells[o + k] -= mean; vary += cells[o + k] ** 2 / 16; }
    if (vary < detail * detail) continue;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const i = o + r * 4 + c, gx = cells[i + 1] - cells[i] + cells[i + 5] - cells[i + 4], gy = cells[i + 4] - cells[i] + cells[i + 5] - cells[i + 1];
      xx += gx * gx; yy += gy * gy; xy += gx * gy;
    }
    const weaker = (xx + yy - Math.hypot(xx - yy, 2 * xy)) / 2;   // near 0 when the brightness changes in one direction only
    if (weaker < 0.12 * (xx + yy)) continue;
    power[p] = vary; use.push(p);
  }
  const wide = 2 * w + 1, votes = new Uint32Array(wide * (h + 1)), found = [];
  const near = (0.36 - 0.28 * similarity) ** 2, alike = (p, q) => {
    const a = power[p], b = power[q];
    if (a > 1.8 * b || b > 1.8 * a) return false;
    const most = 16 * near * (a < b ? a : b);
    let off = 0;
    for (let k = 0, i = p * 16, j = q * 16; k < 16; k++) { const x = cells[i + k] - cells[j + k]; off += x * x; if (off > most) return false; }   // give up early
    return true;
  };
  for (const places of [[0, 3, 5, 10, 12, 15], [1, 4, 6, 9, 11, 14], [2, 7, 8, 13, 5, 10], [0, 2, 7, 9, 12, 14], [1, 3, 6, 8, 13, 15]]) {
    const keys = new Float64Array(use.length);
    for (let n = 0; n < use.length; n++) {
      let code = 7;
      for (const k of places) { code = Math.imul(code ^ (Math.round(cells[use[n] * 16 + k] / step) + 512), 0x01000193); code ^= code >>> 15; }
      keys[n] = (code >>> 0) * 2 ** 20 + use[n];
    }
    keys.sort();
    // Whole numbers in their own lists are much faster than taking the large keys apart every time.
    const spots = new Int32Array(keys.length), codes = new Int32Array(keys.length);
    for (let i = 0; i < keys.length; i++) { const c = Math.floor(keys[i] / 2 ** 20); codes[i] = c | 0; spots[i] = keys[i] - c * 2 ** 20; }
    for (let i = 0; i < keys.length; i++) {
      const code = codes[i], p = spots[i], x = p % w, y = (p - x) / w, end = Math.min(keys.length, i + 200);
      for (let j = i + 1, tries = 0; j < end && tries < 24 && codes[j] === code; j++) {
        const q = spots[j], qx = q % w, dx = qx - x, dy = (q - qx) / w - y;   // sorted, so dy is never negative
        if (dx * dx + dy * dy < 24 * 24) continue;
        tries++;
        if (alike(p, q)) { const v = dy * wide + dx + w; votes[v]++; found.push(v, p); }
      }
    }
  }
  const patches = new Map();   // distance -> places it starts from
  for (let i = 0; i < found.length; i += 2) if (votes[found[i]] >= cluster) { if (!patches.has(found[i])) patches.set(found[i], new Set()); patches.get(found[i]).add(found[i + 1]); }
  const layer = new Uint8ClampedArray(d.length), links = [];
  const paint = (x0, y0) => { for (let y = y0; y < y0 + B; y++) for (let x = x0; x < x0 + B; x++) { const i = (y * w + x) * 4; layer[i] = 47; layer[i + 1] = 227; layer[i + 2] = 211; layer[i + 3] = 150; } };
  for (const [v, starts] of patches) {
    const dx = (v % wide) - w, dy = Math.floor(v / wide), box = (p) => Math.floor(Math.floor(p / w) / 8) * 1000 + Math.floor((p % w) / 8), full = new Map();
    for (const p of starts) full.set(box(p), (full.get(box(p)) ?? 0) + 1);
    const dense = [...starts].filter((p) => full.get(box(p)) >= 20);   // of 64 places in a box of 8x8
    if (dense.length < cluster) continue;
    let sx = 0, sy = 0;
    for (const p of dense) { const x = p % w, y = (p - x) / w; sx += x + B / 2; sy += y + B / 2; paint(x, y); paint(x + dx, y + dy); }
    sx /= dense.length; sy /= dense.length;
    links.push({ from: [sx / w, sy / h], to: [(sx + dx) / w, (sy + dy) / h], blocks: dense.length });
  }
  return { layer, links: links.sort((a, b) => b.blocks - a.blocks).slice(0, 60) };
}
