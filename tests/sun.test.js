import test from 'node:test';
import assert from 'node:assert/strict';
import { sunAt, sunHeight, toUTC, angleFromClicks, measureSun, sunAnswer, sunFits } from '../web/js/sun.js';

const near = (a, b, e) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

test('the sun stands where astronomy says', () => {
  const june = sunAt(new Date('2024-06-20T20:51:00Z')), march = sunAt(new Date('2024-03-20T03:06:00Z'));   // solstice and equinox
  near(june.lat, 23.436, 0.01); near(march.lat, 0, 0.01);
  near(sunAt(new Date('2024-11-03T12:00:00Z')).lon, -4.11, 0.05);   // the sun is 16.4 minutes early in early November
  near(sunHeight(june, 23.436, june.lon), 90, 0.1); near(sunHeight(june, -66.56, june.lon), 0, 0.1);
});
test('camera times become UTC, with summer time', () => {
  const iso = (...a) => toUTC(...a).toISOString().slice(0, 16);
  assert.equal(iso('2026:07:04 13:14:15', { zone: 'Europe/Warsaw' }), '2026-07-04T11:14');
  assert.equal(iso('2026:01:04 13:14:15', { zone: 'Europe/Warsaw' }), '2026-01-04T12:14');
  assert.equal(iso('2026:01:04 13:14:15', { offset: '-03:30' }), '2026-01-04T16:44');
  for (const bad of ['', undefined, '0000:00:00 00:00:00', 'yesterday']) assert.equal(toUTC(bad), null);
});
/** Photograph a pole and its shadow with a pretend camera, then measure it back. */
function scene(height, pitch, pole = 3, [px, pz] = [-1, 9], turn = 0.7) {
  const f = 1500, W = 2000, H = 1500, eye = 1.6, s = Math.sin(pitch), c = Math.cos(pitch), len = pole / Math.tan((height * Math.PI) / 180);
  const see = ([x, y, z]) => { const up = y - eye, depth = z * c + up * s; return [W / 2 + (f * x) / depth, H / 2 - (f * (up * c - z * s)) / depth]; };
  return [{ foot: see([px, 0, pz]), top: see([px, pole, pz]), tip: see([px + len * Math.sin(turn), 0, pz + len * Math.cos(turn)]), level: see([0, eye, 1e6]) }, f, W, H];
}
test('the height of the sun is measured from four clicks', () => {
  for (const height of [15, 35, 60]) for (const pitch of [-0.15, 0, 0.1]) near(angleFromClicks(...scene(height, pitch)), height, 1e-3);
  const m = measureSun(...scene(35, 0), true); near(m.angle, 35, 1e-3); assert.ok(m.off > 1.5 && m.off < 12, m.off);
  assert.equal(measureSun({ foot: [500, 100], top: [500, 50], tip: [600, 100], level: [0, 700] }, 1500, 2000, 1500, true), null);   // foot above eye level
});
test('the right place fits best and a wrong hemisphere does not', () => {
  const taken = { text: '2026:06:21 13:00:00' }, zones = ['Europe/Berlin', 'America/Sao_Paulo'], real = sunHeight(sunAt(toUTC(taken.text, { zone: zones[0] })), 52.5, 13.4);
  const answer = sunAnswer({ angle: real, off: 3 }, taken, zones);
  assert.ok(sunFits(answer, 52.5, 13.4, 0) > 0.99 && sunFits(answer, -23, -46, 1) < 0.1 && sunFits(answer, 38, -3, 0) < 0.5);
});
