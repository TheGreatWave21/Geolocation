import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { project, ray, solve, wobble, unknowns, pinErrors, rms, toLocal, toLatLon } from '../web/js/solver.js';

const W = 1920, H = 1284, near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t, `${m}: ${a} vs ${b}`);
const truth = { x: 12, y: -40, h: 1.7, yaw: 0.35, pitch: 0.08, roll: 0.01, f: 2100 };
const corners = [[10, 5], [24, 12], [30, 45], [14, 60], [38, 30], [22, 90]];
const pin = ([x, y], z = 3, extra = {}) => { const p = project(truth, [x, y, z], W, H); return { x, y, u: p.u, v: p.v, ...extra }; };
const start = { ...truth, x: truth.x + 18, y: truth.y - 14, yaw: truth.yaw - 0.4, f: 1400 };

test('project and ray are opposites', () => {
  const P = [20, 30, 6], p = project(truth, P, W, H), d = ray(truth, p.u, p.v, W, H), k = p.depth / truth.f;
  [truth.x, truth.y, truth.h].forEach((o, i) => near(o + d[i] * k, P[i], 1e-9, 'axis ' + i));
});
test('looking north, an eastern point is on the right and a high point is above', () => {
  const p = project({ x: 0, y: 0, h: 2, yaw: 0, pitch: 0, roll: 0, f: 1000 }, [5, 50, 10], W, H);
  assert.ok(p.u > W / 2 && p.v < H / 2 && p.depth > 0);
});
test('five exact pins give back the camera', () => {
  const r = solve(start, corners.slice(0, 5).map((c) => pin(c)), W, H);
  near(r.pose.x, truth.x, 0.01, 'x'); near(r.pose.y, truth.y, 0.01, 'y'); near(r.pose.yaw, truth.yaw, 1e-3, 'yaw'); near(r.pose.f, truth.f, 2, 'f');
});
test('ground pins also give the tilt', () => {
  const pins = corners.slice(0, 5).map((c, i) => pin(c, i < 3 ? 0 : 4, { ground: i < 3 }));
  const r = solve({ ...start, pitch: 0 }, pins, W, H);
  near(r.pose.pitch, truth.pitch, 1e-3, 'pitch'); near(r.pose.x, truth.x, 0.02, 'x');
});
test('small click errors cause only a small position error', () => {
  const pins = corners.map((c, i) => { const p = pin(c); p.u += [3, -3, 2, -2, 3, -3][i]; return p; });
  const r = solve(start, pins, W, H);
  // The answer must fit the shaky clicks at least as well as the true camera does.
  assert.ok(r.error <= rms(pinErrors(truth, pins, W, H)) + 1e-9);
  // Distance along the viewing direction is the weakest value, so allow a few metres.
  assert.ok(Math.hypot(r.pose.x - truth.x, r.pose.y - truth.y) < 4);
});
test('two pins are refused, four pins have nothing left to check with', () => {
  assert.equal(solve(start, corners.slice(0, 2).map((c) => pin(c)), W, H), null);
  const four = corners.slice(0, 4).map((c) => pin(c));
  assert.equal(unknowns(four).spare, 0);
  assert.equal(wobble(truth, four, W, H), null);
});
test('a wrong pin shows up as a large wobble', () => {
  const pins = corners.map((c) => pin(c)), clean = wobble(truth, pins, W, H);
  pins[2].u += 150;
  const r = solve(start, pins, W, H);
  assert.ok(clean < 0.1 && wobble(r.pose, pins, W, H) > 2, 'clean ' + clean);
});
test('latitude and longitude survive the round trip', () => {
  const region = { lat: -19.9, lon: -43.9 }, [x, y] = toLocal(region, -19.905, -43.88), [a, b] = toLatLon(region, x, y);
  near(a, -19.905, 1e-9, 'lat'); near(b, -43.88, 1e-9, 'lon');
});
test('Kraków demo locks near the position found by the separate Python solver', () => {
  const demo = JSON.parse(readFileSync(new URL('../web/demo/krakow.json', import.meta.url), 'utf8'));
  const region = JSON.parse(readFileSync(new URL('../data/regions/krakow-demo.json', import.meta.url), 'utf8'));
  const r = solve(demo.pose, demo.pins, demo.width, demo.height), [x, y] = toLocal(region, 50.061195, 19.947337);
  assert.ok(Math.hypot(r.pose.x - x, r.pose.y - y) < 8, `moved ${Math.hypot(r.pose.x - x, r.pose.y - y)} m`);
  assert.ok(r.error < 20 && Math.max(...pinErrors(r.pose, demo.pins, demo.width, demo.height).map(Math.abs)) < 30);
});
