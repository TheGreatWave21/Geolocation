// Flat map drawing: the full-screen map and the dotted mini-map.
const TURQ = '#2fe3d3', WHITE = '#f5f5f3';

export function fitCanvas(canvas) {
  const ratio = Math.min(devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
  }
  const c = canvas.getContext('2d');
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, w, h);
  return [c, w, h];
}

/** Converts between metres and canvas pixels. `turn` rotates the map so that this heading is up. */
export function frame(w, h, centre, scale, turn = 0, cx = w / 2, cy = h / 2) {
  const s = Math.sin(turn), k = Math.cos(turn);
  return {
    to: ([x, y]) => { const e = x - centre[0], n = y - centre[1]; return [cx + (e * k - n * s) * scale, cy - (e * s + n * k) * scale]; },
    from: (px, py) => { const a = (px - cx) / scale, b = (cy - py) / scale; return [centre[0] + a * k + b * s, centre[1] - a * s + b * k]; },
  };
}

function trace(c, region, to, w, h) {
  c.beginPath();
  for (const b of region.buildings) {
    const p = b.ring.map(to);
    if (p.every(([x]) => x < 0) || p.every(([x]) => x > w) || p.every(([, y]) => y < 0) || p.every(([, y]) => y > h)) continue;
    p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
  }
}

function cone(c, to, pose, halfView, length) {
  const at = (a) => to([pose.x + Math.sin(pose.yaw + a) * length, pose.y + Math.cos(pose.yaw + a) * length]), o = to([pose.x, pose.y]);
  c.beginPath(); c.moveTo(...o); c.lineTo(...at(-halfView)); c.lineTo(...at(halfView)); c.closePath();
}

export function drawMap(canvas, region, view, pose, halfView, pins = [], target = null, streets = null) {
  const [c, w, h] = fitCanvas(canvas);
  if (!region) return null;
  const f = frame(w, h, view.centre, view.scale);
  c.strokeStyle = '#2c2c2c'; c.lineWidth = Math.max(2, 5 * view.scale); c.lineCap = c.lineJoin = 'round';
  c.beginPath();
  for (const r of region.roads) r.line.map(f.to).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.stroke();
  trace(c, region, f.to, w, h);
  c.fillStyle = '#1d1d1d'; c.fill(); c.strokeStyle = '#777'; c.lineWidth = 1; c.stroke();
  if (view.scale > 1.2) {
    c.fillStyle = '#a5a5a3'; c.font = '13px Bahnschrift, sans-serif'; c.textAlign = 'center';
    const seen = new Set();
    for (const r of region.roads) {
      const [x, y] = f.to(r.line[r.line.length >> 1]);
      if (seen.has(r.name) || x < 0 || y < 0 || x > w || y > h) continue;
      seen.add(r.name); c.fillText(r.name, x, y);
    }
  }
  c.fillStyle = '#a5a5a3';
  for (const p of streets?.spots ?? []) { c.beginPath(); c.arc(...f.to(p), 2.5, 0, 7); c.fill(); }   // here somebody took a street picture
  if (pose) {
    cone(c, f.to, pose, halfView, 90); c.globalAlpha = 0.3; c.fillStyle = TURQ; c.fill(); c.globalAlpha = 1;
    const [x, y] = f.to([pose.x, pose.y]);
    c.beginPath(); c.arc(x, y, 8, 0, 7); c.fill(); c.strokeStyle = '#000'; c.lineWidth = 3; c.stroke();
  }
  if (target) {
    const [x, y] = f.to(target.at);
    c.beginPath(); c.arc(x, y, 16, 0, 7); c.strokeStyle = WHITE; c.lineWidth = 2; c.stroke();
    c.font = '600 15px Bahnschrift, sans-serif'; c.textAlign = 'left'; c.lineWidth = 5; c.strokeStyle = '#000'; c.fillStyle = WHITE;
    c.strokeText(target.label, x + 24, y + 5); c.fillText(target.label, x + 24, y + 5);
  }
  for (const p of pins) { c.beginPath(); c.arc(...f.to([p.x, p.y]), 7, 0, 7); c.strokeStyle = WHITE; c.lineWidth = 2; c.stroke(); }
  c.font = '600 15px Bahnschrift, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  (streets?.found ?? []).forEach((p, i) => {   // matches: numbers beside their spot, so that the camera dot stays visible
    const [x, y] = f.to(p), on = i === streets.chosen;
    c.beginPath(); c.arc(x, y - 26, 13, 0, 7); c.fillStyle = on ? TURQ : WHITE; c.fill();
    c.beginPath(); c.moveTo(x, y - 13); c.lineTo(x, y - 4); c.strokeStyle = on ? TURQ : WHITE; c.lineWidth = 2; c.stroke();
    c.fillStyle = '#000'; c.fillText(i + 1, x, y - 25);
  });
  c.textBaseline = 'alphabetic';
  return f;
}

const raster = document.createElement('canvas');
/** Mini-map made of dots: buildings are drawn very small, then every pixel becomes one dot. */
export function drawMini(canvas, region, pose, halfView) {
  const [c, w, h] = fitCanvas(canvas), step = 7, n = Math.floor(w / step), scale = w / 170;
  const small = frame(n, n, [pose.x, pose.y], scale / step, pose.yaw, n / 2, n * 0.74);
  raster.width = raster.height = n;
  const r = raster.getContext('2d', { willReadFrequently: true });
  trace(r, region, small.to, n, n); r.fillStyle = '#fff'; r.fill();
  const pixels = r.getImageData(0, 0, n, n).data, ox = w / 2, oy = h * 0.74;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = (i + 0.5) * step, y = (j + 0.5) * step;
    if (Math.hypot(x - w / 2, y - h / 2) > w / 2 - 9) continue;
    const solid = pixels[(j * n + i) * 4 + 3] > 110, seen = Math.abs(Math.atan2(x - ox, oy - y)) < halfView;
    c.globalAlpha = seen ? 1 : solid ? 0.62 : 0.28; c.fillStyle = seen ? TURQ : WHITE;
    c.beginPath(); c.arc(x, y, solid ? 2.7 : 1.1, 0, 7); c.fill();
  }
  c.globalAlpha = 1; c.fillStyle = WHITE; c.strokeStyle = '#000'; c.lineWidth = 3;
  c.beginPath(); c.arc(ox, oy, 7, 0, 7); c.fill(); c.stroke();
}

/** Enlarged map used to choose which building corner belongs to a pin. */
export function drawPicker(canvas, region, pose, halfView, scale, pins, hover) {
  const [c, w, h] = fitCanvas(canvas), f = frame(w, h, [pose.x, pose.y], scale, pose.yaw, w / 2, h * 0.85);
  cone(c, f.to, pose, halfView, 400); c.globalAlpha = 0.16; c.fillStyle = TURQ; c.fill(); c.globalAlpha = 1;
  trace(c, region, f.to, w, h); c.fillStyle = '#262626'; c.fill(); c.strokeStyle = '#999'; c.lineWidth = 1.2; c.stroke();
  c.beginPath(); c.arc(...f.to([pose.x, pose.y]), 7, 0, 7); c.fillStyle = TURQ; c.fill();
  const ring = (p, r, colour) => { c.beginPath(); c.arc(...f.to(p), r, 0, 7); c.strokeStyle = colour; c.lineWidth = 2.5; c.stroke(); };
  pins.forEach((p) => ring([p.x, p.y], 7, WHITE));
  if (hover) ring(hover, 9, TURQ);
  return f;
}

export function nearestCorner(region, to, px, py, limit = 28) {
  let best = null, d = limit;
  for (const b of region.buildings) for (const p of b.ring) {
    const [x, y] = to(p), q = Math.hypot(x - px, y - py);
    if (q < d) { d = q; best = p; }
  }
  return best;
}
