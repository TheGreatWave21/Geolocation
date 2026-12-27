// A globe made of land dots. Places that no longer fit fade out, AI guesses light up.
import { fitCanvas } from './map.js';

const TURQ = '#2fe3d3', WHITE = '#f5f5f3', RAD = Math.PI / 180;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Globe {
  constructor(canvas) {
    this.canvas = canvas;
    this.lat = 25; this.lon = 10; this.zoom = 1; this.goal = null; this.marks = []; this.spin = true; this.onpick = null;
    canvas.onpointerdown = (e) => { this.drag = [e.clientX, e.clientY]; this.from = this.drag; this.goal = null; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = (e) => {
      if (!this.drag || (this.from && Math.hypot(e.clientX - this.from[0], e.clientY - this.from[1]) < 5)) return;
      this.from = null;   // far enough: this is a drag, not a click
      const k = 0.3 / this.zoom;
      this.lon -= (e.clientX - this.drag[0]) * k;
      this.lat = Math.max(-80, Math.min(80, this.lat + (e.clientY - this.drag[1]) * k));
      this.drag = [e.clientX, e.clientY]; this.spin = false;
    };
    canvas.onpointercancel = () => { this.drag = this.from = null; };
    canvas.onpointerup = (e) => {
      const spot = this.from && this.under(e.offsetX, e.offsetY);
      this.drag = this.from = null;
      if (spot) this.onpick?.(...spot);
    };
    canvas.onwheel = (e) => { this.goal = null; this.spin = false; this.zoom = Math.max(0.8, Math.min(12, this.zoom * Math.exp(-e.deltaY * 0.0015))); };
  }

  setWorld(dots) {
    // Unit vectors once, so that turning the globe is only a little arithmetic per dot.
    this.points = dots.map(([lat, lon]) => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)]);
    this.fit = new Float32Array(dots.length).fill(1); this.fitGoal = this.fit.slice();
    this.glow = new Float32Array(dots.length); this.glowGoal = this.glow.slice();
  }

  /** `fit`: how well each dot fits the answers. `glow`: 0 outside the search area, up to 1 where it is most likely. */
  show(fit, glow) { this.fitGoal.set(fit); this.glowGoal.set(glow); }

  flyTo(lat, lon, zoom = 1) { this.goal = { lat, lon, zoom }; this.spin = false; }

  /** Latitude and longitude under a point of the canvas, or null beside the globe. */
  under(px, py) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, R = Math.min(w, h) * 0.44 * this.zoom;
    const x = (px - w / 2) / R, y = (h / 2 - py) / R, z = Math.sqrt(1 - x * x - y * y);
    if (Number.isNaN(z)) return null;
    const sa = Math.sin(this.lat * RAD), ca = Math.cos(this.lat * RAD), so = Math.sin(this.lon * RAD), co = Math.cos(this.lon * RAD), a = z * ca - y * sa;
    return [Math.asin(y * ca + z * sa) / RAD, Math.atan2(x * co + a * so, a * co - x * so) / RAD];
  }

  reset() { this.fitGoal.fill(1); this.glowGoal.fill(0); this.marks = []; this.spin = true; this.goal = { lat: 25, lon: this.lon, zoom: 1 }; }

  draw(dt) {
    const [c, w, h] = fitCanvas(this.canvas), k = calm ? 1 : 1 - Math.exp(-dt * 3.2);
    if (this.goal) {
      this.lon += ((((this.goal.lon - this.lon) % 360) + 540) % 360 - 180) * k * 0.8;
      this.lat += (this.goal.lat - this.lat) * k * 0.8;
      this.zoom *= (this.goal.zoom / this.zoom) ** (k * 0.8);
    }
    if (this.spin && !calm) { this.lon += dt * 5; if (this.goal) this.goal.lon = this.lon; }
    const R = Math.min(w, h) * 0.44 * this.zoom, cx = w / 2, cy = h / 2;
    const sa = Math.sin(this.lat * RAD), ca = Math.cos(this.lat * RAD), so = Math.sin(this.lon * RAD), co = Math.cos(this.lon * RAD);
    const place = ([x, y, z]) => { const a = x * so + z * co; return [cx + R * (x * co - z * so), cy - R * (y * ca - a * sa), y * sa + a * ca]; };
    c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fillStyle = '#0b0b0b'; c.fill();
    const levels = [[], [], [], []], lights = [], size = Math.min(4.2, Math.max(1, R / 330));
    for (let i = 0; i < this.points.length; i++) {
      this.fit[i] += (this.fitGoal[i] - this.fit[i]) * k;
      this.glow[i] += (this.glowGoal[i] - this.glow[i]) * k;
      const p = place(this.points[i]);
      if (p[2] < 0.02 || p[0] < -5 || p[1] < -5 || p[0] > w + 5 || p[1] > h + 5) continue;
      if (this.glow[i] > 0.02) lights.push([p, this.glow[i]]);
      const f = this.fit[i];
      levels[f > 0.45 ? 3 : f > 0.12 ? 2 : f > 0.045 ? 1 : 0].push(p);
    }
    const dim = lights.length ? 0.45 : 1;   // the search area should stand out
    [[0.17, 0.75], [0.3, 0.9], [0.55, 1.1], [0.95, 1.5]].forEach(([alpha, r], i) => {
      c.globalAlpha = alpha * dim; c.fillStyle = WHITE; c.beginPath();
      for (const [x, y, z] of levels[i]) { const q = r * size * (0.45 + 0.55 * z); c.moveTo(x + q, y); c.arc(x, y, q, 0, 7); }
      c.fill();
    });
    // The search area: overlapping discs in one path melt into a single shape.
    const disc = (R * 104) / 6371;
    c.globalAlpha = 0.24; c.fillStyle = TURQ; c.beginPath();
    for (const [[x, y, z], g] of lights) { const q = disc * Math.min(1, g * 6) * (0.4 + 0.6 * z); c.moveTo(x + q, y); c.arc(x, y, q, 0, 7); }
    c.fill(); c.globalAlpha = 1; c.beginPath();
    for (const [[x, y, z], g] of lights) { const q = size * (0.9 + 2.6 * g) * (0.5 + 0.5 * z); c.moveTo(x + q, y); c.arc(x, y, q, 0, 7); }
    c.fill();
    c.font = '600 15px Bahnschrift, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const m of this.marks) {
      const a = m.lat * RAD, o = m.lon * RAD, [x, y, z] = place([Math.cos(a) * Math.sin(o), Math.sin(a), Math.cos(a) * Math.cos(o)]);
      if (z < 0.05) continue;
      c.beginPath(); c.arc(x, y, 15, 0, 7); c.fillStyle = m.strong ? TURQ : '#000'; c.fill();
      c.strokeStyle = m.strong ? '#000' : WHITE; c.lineWidth = m.strong ? 4 : 2; c.stroke();
      c.fillStyle = m.strong ? '#000' : WHITE; c.fillText(m.key, x, y + 1);
    }
  }
}
