import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPhotoFile, readTiff, position, jpegQuality, strings } from '../web/js/metadata.js';

const bytes = (...p) => Uint8Array.from(p.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : x)));
const b32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255], b16 = (n) => [n >> 8, n & 255];

/** A small big-endian EXIF block with a camera name, a GPS position and a preview. */
function exif() {
  const entry = (tag, type, count, value) => [...b16(tag), ...b16(type), ...b32(count), ...value];
  const angle = (a, b, c) => [a, 1, b, 1, c, 100].flatMap(b32);
  // 0 header, 8 main table (3 entries), 50 GPS table (4), 104 preview table (2), 134 data
  return bytes('MM', b16(42), b32(8),
    b16(3), entry(0x110, 2, 8, b32(134)), entry(0x112, 3, 1, [...b16(6), 0, 0]), entry(0x8825, 4, 1, b32(50)), b32(104),
    b16(4), entry(1, 2, 2, bytes('S\0\0\0')), entry(2, 5, 3, b32(142)), entry(3, 2, 2, bytes('E\0\0\0')), entry(4, 5, 3, b32(166)), b32(0),
    b16(2), entry(0x201, 4, 1, b32(190)), entry(0x202, 4, 1, b32(4)), b32(0),
    'TestCam\0', angle(33, 51, 3600), angle(151, 12, 0), [0xff, 0xd8, 0xff, 0xd9]);
}
const part = (marker, body) => [0xff, marker, ...b16(body.length + 2), ...body];

test('camera, position and preview are read from a JPEG', () => {
  const f = readPhotoFile(bytes([0xff, 0xd8], part(0xe1, bytes('Exif\0\0', [...exif()])), part(0xfe, bytes('hello')), [0xff, 0xd9], 'hidden tail'));
  assert.equal(f.kind, 'JPEG');
  assert.deepEqual(f.groups[0].rows, [['Camera model', 'TestCam'], ['Orientation', 'turned 90° right']]);
  assert.ok(Math.abs(f.position.lat + 33.86) < 1e-9 && Math.abs(f.position.lon - 151.2) < 1e-9);
  assert.deepEqual([...f.thumb], [0xff, 0xd8, 0xff, 0xd9]);
  assert.equal(f.turn, 6);
  assert.deepEqual(f.jpeg.comments, ['hello']);
  assert.equal(f.jpeg.after, 11);
});
test('PNG and WebP blocks are read', () => {
  const png = readPhotoFile(bytes('\x89PNG\r\n\x1a\n', b32(8), 'tEXt', 'Software', b32(0), b32(exif().length), 'eXIf', [...exif()], b32(0)));
  assert.equal(png.kind, 'PNG'); assert.equal(Math.round(png.position.lat), -34);
  const e = [...exif()], webp = readPhotoFile(bytes('RIFF', b32(0), 'WEBP', 'EXIF', [e.length, 0, 0, 0], e));
  assert.equal(webp.kind, 'WebP'); assert.equal(webp.groups[0].rows[0][1], 'TestCam');
});
test('editing notes and content credentials are found', () => {
  const xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:Description xmp:CreatorTool="Photo &amp; Co"><dc:title><rdf:Alt><rdf:li xml:lang="x">Harbour</rdf:li></rdf:Alt></dc:title></rdf:Description></x:xmpmeta>';
  const f = readPhotoFile(bytes([0xff, 0xd8], part(0xe1, bytes('http://ns.adobe.com/xap/1.0/\0' + xmp)), part(0xeb, bytes('JP\0\0jumb c2pa.actions.v2\0 made by TestTool')), [0xff, 0xd9]));
  assert.deepEqual(f.groups[0].rows, [['xmp:CreatorTool', 'Photo & Co'], ['dc:title', 'Harbour']]);
  assert.deepEqual(f.credentials.labels, ['c2pa.actions.v2']);
});
test('damaged files never crash the reader', () => {
  const good = bytes([0xff, 0xd8], part(0xe1, bytes('Exif\0\0', [...exif()])), [0xff, 0xd9]);
  for (let i = 0; i < good.length; i++) { for (const v of [0, 255, 7]) { const bad = good.slice(); bad[i] = v; readPhotoFile(bad); } readPhotoFile(good.slice(0, i)); }
  assert.equal(position(readTiff(new Uint8Array(3))), null);
});
test('JPEG quality and structure of the demo photo', () => {
  const j = readPhotoFile(new Uint8Array(readFileSync(new URL('../web/demo/krakow.jpg', import.meta.url)))).jpeg;
  assert.ok(j.quality >= 50 && j.quality <= 100 && j.tables.length >= 1 && j.kind);
  assert.deepEqual(jpegQuality(new Array(64).fill(1)), { quality: 100, exact: true });
});
test('readable text is found with its shortest length', () => {
  assert.deepEqual(strings(bytes([1, 2], 'Photoshop', [0], 'abc', [0]), 5), ['Photoshop']);
});
