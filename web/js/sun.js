// Where can a photo with this shadow and this time have been taken? No browser code, so Node can test it.
const RAD = Math.PI / 180;

/** The point on Earth where the sun stands straight overhead (accurate to a few hundredths of a degree). */
export function sunAt(date) {
  const n = date / 86400000 + 2440587.5 - 2451545, g = (357.529 + 0.98560028 * n) * RAD, q = 280.459 + 0.98564736 * n;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = (23.439 - 0.00000036 * n) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD, sidereal = 280.46061837 + 360.98564736629 * n;
  return { lat: Math.asin(Math.sin(e) * Math.sin(L)) / RAD, lon: ((((ra - sidereal) % 360) + 540) % 360) - 180 };
}

/** Height of the sun above the horizon in degrees. */
export function sunHeight(sun, lat, lon) {
  return Math.asin(Math.sin(lat * RAD) * Math.sin(sun.lat * RAD) + Math.cos(lat * RAD) * Math.cos(sun.lat * RAD) * Math.cos((lon - sun.lon) * RAD)) / RAD;
}

/** Minutes that a time zone is ahead of UTC at a moment, summer time included. */
function ahead(date, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(date).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - date) / 60000);
}

/** Camera times look like "2026:05:04 13:14:15". `offset` ("+02:00") or `zone` ("Europe/Warsaw") says which clock it was. */
export function toUTC(text, { offset, zone } = {}) {
  const m = /^(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/.exec(text ?? '');
  if (!m || m[1] < 1990) return null;
  const local = Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6] ?? 0), o = /^([+-])(\d\d):(\d\d)/.exec(offset ?? '');
  if (o) return new Date(local - (o[1] === '-' ? -1 : 1) * (Number(o[2]) * 60 + Number(o[3])) * 60000);
  if (!zone) return new Date(local);
  const guess = new Date(local - ahead(new Date(local), zone) * 60000);
  return new Date(local - ahead(guess, zone) * 60000);   // twice, for days on which the clocks change
}

/**
 * Height of the sun from four clicks: the foot and top of something upright, the tip of its shadow, and eye level.
 * Think of the camera standing 1 unit above flat ground. Every pixel is a ray; rays that point down hit the
 * ground at a known spot. That gives the length of the shadow and the height of the pole in the same unit.
 */
export function angleFromClicks({ foot, top, tip, level }, f, W, H) {
  const pitch = Math.atan((level[1] - H / 2) / f), s = Math.sin(pitch), c = Math.cos(pitch);
  const ray = ([u, v]) => { const x = (u - W / 2) / f, y = (H / 2 - v) / f; return { side: x, up: y * c + s, far: c - y * s }; };
  const ground = (p) => { const r = ray(p); return r.up < -1e-4 ? [-r.side / r.up, -r.far / r.up] : null; };
  const a = ground(foot), b = ground(tip), r = ray(top);
  if (!a || !b) return null;
  const t = (r.side * a[0] + r.far * a[1]) / (r.side ** 2 + r.far ** 2), height = 1 + r.up * t, shadow = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return height > 0 && shadow > 0 ? Math.atan2(height, shadow) / RAD : null;
}

/** The angle together with its uncertainty: move every click a little and see how much the answer changes. */
export function measureSun(clicks, f, W, H, sureOfZoom) {
  const angle = angleFromClicks(clicks, f, W, H);
  if (angle === null) return null;
  let spread = 1.5 ** 2;   // poles and ground are never perfectly straight
  const change = (moved, zoom = f) => { const x = angleFromClicks(moved, zoom, W, H); spread += x === null ? 900 : (x - angle) ** 2; };
  for (const [name, axis, step] of [['foot', 0, 0.004], ['foot', 1, 0.004], ['top', 0, 0.004], ['top', 1, 0.004], ['tip', 0, 0.004], ['tip', 1, 0.004], ['level', 1, 0.015]]) {
    const p = [...clicks[name]]; p[axis] += step * Math.max(W, H);
    change({ ...clicks, [name]: p });
  }
  change(clicks, f * (sureOfZoom ? 1.03 : 1.15));
  return { angle, off: Math.sqrt(spread) };
}

/** Prepare the answer for the globe: the sun for every time zone, so that each dot is only a little arithmetic. */
export function sunAnswer(measured, taken, zones) {
  const one = taken.offset ? sunAt(toUTC(taken.text, { offset: taken.offset })) : null;
  return { ...measured, suns: zones.map((zone) => one ?? sunAt(toUTC(taken.text, { zone }))) };
}

/** 1 where the sun stood at the measured height, falling to 0.02: the camera clock may be wrong. */
export function sunFits({ angle, off, suns }, lat, lon, zone) {
  const d = (sunHeight(suns[zone], lat, lon) - angle) / Math.hypot(off, 0.6);
  return 0.02 + 0.98 * Math.exp((-d * d) / 2);
}
