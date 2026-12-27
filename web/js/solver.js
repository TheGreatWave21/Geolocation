// Camera maths. No browser code in here, so Node can test it.
//
// World: x = east, y = north, z = up, in metres.
// Pose:  { x, y, h, yaw, pitch, roll, f }  angles in radians, yaw clockwise from north,
//        h = camera height, f = focal length in photo pixels (large f = zoomed in).

export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function basis({ yaw, pitch, roll }) {
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  const sr = Math.sin(roll), cr = Math.cos(roll);
  const forward = [sy * cp, cy * cp, sp], r = [cy, -sy, 0], u = [-sy * sp, -cy * sp, cp];
  return {
    forward,
    right: r.map((v, i) => v * cr + u[i] * sr),
    up: u.map((v, i) => v * cr - r[i] * sr),
  };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** World point -> photo pixel. `depth` is negative when the point is behind the camera. */
export function project(pose, [x, y, z], W, H) {
  const b = basis(pose), d = [x - pose.x, y - pose.y, z - pose.h], depth = dot(d, b.forward);
  return { u: W / 2 + (pose.f * dot(d, b.right)) / depth, v: H / 2 - (pose.f * dot(d, b.up)) / depth, depth };
}

/** Photo pixel -> direction in the world. */
export function ray(pose, u, v, W, H) {
  const b = basis(pose);
  return [0, 1, 2].map((i) => b.forward[i] * pose.f + b.right[i] * (u - W / 2) + b.up[i] * (H / 2 - v));
}

/**
 * How far each pin is off, in pixels.
 * A pin says "this pixel lies on the vertical edge at map corner (x, y)". The height is not needed,
 * because only the compass direction of the pixel is compared with the direction of the corner.
 * With `ground: true` the pixel is the foot of that edge, which also gives a vertical error.
 */
export function pinErrors(pose, pins, W, H) {
  const out = [];
  for (const p of pins) {
    const d = ray(pose, p.u, p.v, W, H), ex = p.x - pose.x, ey = p.y - pose.y;
    out.push(wrap(Math.atan2(ex, ey) - Math.atan2(d[0], d[1])) * pose.f);
    if (p.ground) out.push((Math.atan2(-pose.h, Math.hypot(ex, ey)) - Math.atan2(d[2], Math.hypot(d[0], d[1]))) * pose.f);
  }
  return out;
}

export const rms = (e) => (e.length ? Math.sqrt(e.reduce((s, v) => s + v * v, 0) / e.length) : 0);

/** Gaussian elimination for a small system A x = b. */
function solveLinear(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    x[i] = M[i][n];
    for (let j = i + 1; j < n; j++) x[i] -= M[i][j] * x[j];
    x[i] /= M[i][i];
  }
  return x;
}

// The solver changes scaled steps: 1 m, 0.02 rad, 5 % zoom, 0.02 rad.
const STEP = { x: 1, y: 1, yaw: 0.02, f: 0.05, pitch: 0.02 };
const nudge = (pose, keys, d) => {
  const q = { ...pose };
  keys.forEach((k, i) => (k === 'f' ? (q.f *= Math.exp(d[i] * STEP.f)) : (q[k] += d[i] * STEP[k])));
  return q;
};

/** Levenberg-Marquardt: walk downhill until the pin errors stop shrinking. */
function descend(start, pins, keys, W, H, rounds = 60) {
  const cost = (q) => pinErrors(q, pins, W, H).reduce((s, v) => s + v * v, 0);
  let pose = start, c = cost(pose), damping = 1e-2;
  for (let round = 0; round < rounds; round++) {
    const e = pinErrors(pose, pins, W, H), h = 1e-4;
    const J = keys.map((_, i) => {
      const d = keys.map((__, j) => (i === j ? h : 0));
      return pinErrors(nudge(pose, keys, d), pins, W, H).map((v, k) => (v - e[k]) / h);
    });
    const A = J.map((a) => J.map((b) => a.reduce((s, v, k) => s + v * b[k], 0)));
    const g = J.map((a) => -a.reduce((s, v, k) => s + v * e[k], 0));
    let better = false;
    for (let t = 0; t < 8 && !better; t++) {
      const d = solveLinear(A.map((r, i) => r.map((v, j) => (i === j ? v * (1 + damping) + 1e-9 : v))), g);
      const next = d && nudge(pose, keys, d), nc = next ? cost(next) : Infinity;
      if (nc < c) {
        better = true;
        damping = Math.max(damping / 5, 1e-9);
        if (c - nc < 1e-10 * (1 + c)) return { pose: next, cost: nc };
        pose = next; c = nc;
      } else damping *= 6;
    }
    if (!better) break;
  }
  return { pose, cost: c };
}

/** Which values can be found from these pins? Fewer pins means fewer values. */
export function unknowns(pins) {
  const ground = pins.filter((p) => p.ground).length, measured = pins.length + ground;
  const keys = ['x', 'y', 'yaw'];
  if (ground) keys.push('pitch');
  if (measured > keys.length) keys.push('f');
  return { keys, measured, enough: pins.length >= 3 && measured >= keys.length, spare: measured - keys.length };
}

const plausible = (pose, pins, W, H) =>
  pose.f > 0.25 * W && pose.f < 12 * W && Math.abs(pose.pitch) < 1.2 &&
  pins.every((p) => project(pose, [p.x, p.y, pose.h], W, H).depth > 1);

/**
 * Find the camera from pins. Starts from several places around the current pose, because walking
 * downhill from only one place can end in the wrong valley.
 * Returns null when there are too few pins or no believable answer.
 */
export function solve(pose, pins, W, H) {
  const info = unknowns(pins);
  if (!info.enough) return null;
  let best = null;
  const tryFrom = (s) => {
    const r = descend(s, pins, info.keys, W, H);
    if (Number.isFinite(r.cost) && plausible(r.pose, pins, W, H) && (!best || r.cost < best.cost * 0.999 - 1e-9)) best = r;
  };
  tryFrom(pose);
  for (const zoom of info.keys.includes('f') ? [1, 0.6, 1.7] : [1])
    for (const radius of [0, 15, 45])
      for (let k = 0; k < (radius ? 8 : 1); k++) {
        const a = (k * Math.PI) / 4;
        const s = { ...pose, f: pose.f * zoom, x: pose.x + radius * Math.sin(a), y: pose.y + radius * Math.cos(a) };
        const off = pinErrors(s, pins.map((p) => ({ ...p, ground: false })), W, H).map((e) => e / s.f);
        s.yaw += Math.atan2(off.reduce((t, v) => t + Math.sin(v), 0), off.reduce((t, v) => t + Math.cos(v), 0));
        tryFrom(s);
      }
  if (!best) return null;
  return { pose: { ...best.pose, yaw: wrap(best.pose.yaw) }, error: rms(pinErrors(best.pose, pins, W, H)), ...info };
}

/**
 * How much one bad pin could matter: leave out each pin in turn, solve again and report the
 * largest move in metres. Null when there are no spare measurements to do that with.
 */
export function wobble(pose, pins, W, H) {
  const { keys } = unknowns(pins);
  let worst = null;
  for (let i = 0; i < pins.length; i++) {
    const rest = pins.filter((_, j) => j !== i);
    if (rest.length + rest.filter((p) => p.ground).length < keys.length) return null;
    const q = descend(pose, rest, keys, W, H).pose;
    if (!plausible(q, rest, W, H)) return Infinity;
    worst = Math.max(worst ?? 0, Math.hypot(q.x - pose.x, q.y - pose.y));
  }
  return worst;
}

/** Same series as local_scale() in app.py. */
export function localScale(lat) {
  const p = (lat * Math.PI) / 180;
  return [111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p), 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p)];
}
export const toLatLon = (region, x, y) => {
  const [a, b] = localScale(region.lat);
  return [region.lat + y / b, region.lon + x / a];
};
export const toLocal = (region, lat, lon) => {
  const [a, b] = localScale(region.lat);
  return [(lon - region.lon) * a, (lat - region.lat) * b];
};
