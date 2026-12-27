// Reads everything a photo file says about itself. The bytes come from strangers, so every reader
// must survive damaged or invented values. No browser code, so Node can test it.
import { toUTC } from './sun.js';

const text = (b, from = 0, to = b.length) => { let s = ''; for (let i = from; i < Math.min(to, b.length); i++) s += String.fromCharCode(b[i]); return s; };
const utf8 = (b) => new TextDecoder().decode(b);
const starts = (b, s, at = 0) => text(b, at, at + s.length) === s;
const be32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

const MARKERS = { 0xc0: 'Baseline image', 0xc1: 'Extended image', 0xc2: 'Progressive image', 0xc4: 'Huffman tables', 0xda: 'Image data', 0xdb: 'Quantisation tables', 0xdd: 'Restart interval', 0xfe: 'Comment', 0xd9: 'End' };

/** The parts of a JPEG file: [{ marker, name, at, body }]. */
export function jpegParts(b) {
  const parts = [];
  if (b[0] !== 0xff || b[1] !== 0xd8) return parts;
  let at = 2;
  while (at < b.length - 1) {
    if (b[at] !== 0xff) break;
    const marker = b[at + 1];
    if (marker === 0xff) { at++; continue; }
    const name = MARKERS[marker] ?? (marker >= 0xe0 && marker <= 0xef ? `Application data ${marker - 0xe0}` : `Marker ${marker.toString(16)}`);
    if (marker === 0xd9) { parts.push({ marker, name, at, body: b.subarray(at + 2) }); break; }   // body: bytes after the end
    const size = (b[at + 2] << 8) | b[at + 3];
    if (!(size >= 2)) break;
    const part = { marker, name, at, body: b.subarray(at + 4, at + 2 + size) };
    parts.push(part);
    at += 2 + size;
    if (marker === 0xda) {   // the compressed picture runs until the next real marker
      while (at < b.length - 1 && !(b[at] === 0xff && b[at + 1] !== 0 && b[at + 1] !== 0xff && !(b[at + 1] >= 0xd0 && b[at + 1] <= 0xd7))) at++;
      part.length = at - part.at;
    }
  }
  return parts;
}

/** Named blocks of a PNG or WebP file. */
function chunks(b) {
  const out = [], png = starts(b, '\x89PNG'), webp = starts(b, 'RIFF') && starts(b, 'WEBP', 8);
  for (let at = png ? 8 : 12; (png || webp) && at + 8 <= b.length;) {
    const size = png ? be32(b, at) : le32(b, at + 4);
    out.push({ name: text(b, png ? at + 4 : at, png ? at + 8 : at + 4), body: b.subarray(at + 8, at + 8 + size) });
    at += png ? size + 12 : 8 + size + (size & 1);
  }
  return out;
}

const TAGS = { 0x100: 'Image width', 0x101: 'Image height', 0x103: 'Compression', 0x10e: 'Description', 0x10f: 'Camera maker', 0x110: 'Camera model', 0x112: 'Orientation', 0x11a: 'X resolution', 0x11b: 'Y resolution', 0x128: 'Resolution unit', 0x131: 'Software', 0x132: 'File changed', 0x13b: 'Artist', 0x13c: 'Computer', 0x201: 'Preview position', 0x202: 'Preview size', 0x213: 'YCbCr positioning', 0x8298: 'Copyright', 0x829a: 'Exposure time', 0x829d: 'Aperture', 0x8822: 'Exposure program', 0x8827: 'ISO', 0x8830: 'Sensitivity type', 0x9000: 'EXIF version', 0x9003: 'Photo taken', 0x9004: 'Digitised', 0x9010: 'Time zone (changed)', 0x9011: 'Time zone (taken)', 0x9012: 'Time zone (digitised)', 0x9101: 'Components', 0x9201: 'Shutter speed value', 0x9202: 'Aperture value', 0x9203: 'Brightness value', 0x9204: 'Exposure correction', 0x9205: 'Largest aperture', 0x9206: 'Subject distance', 0x9207: 'Metering', 0x9208: 'Light source', 0x9209: 'Flash', 0x920a: 'Focal length', 0x9214: 'Subject area', 0x927c: 'Maker note', 0x9286: 'User comment', 0x9290: 'Fraction of a second (changed)', 0x9291: 'Fraction of a second (taken)', 0x9292: 'Fraction of a second (digitised)', 0xa000: 'Flashpix version', 0xa001: 'Colour space', 0xa002: 'Photo width', 0xa003: 'Photo height', 0xa20e: 'Sensor X resolution', 0xa20f: 'Sensor Y resolution', 0xa217: 'Sensing method', 0xa300: 'File source', 0xa301: 'Scene type', 0xa401: 'Processing', 0xa402: 'Exposure mode', 0xa403: 'White balance', 0xa404: 'Digital zoom', 0xa405: 'Focal length (35 mm)', 0xa406: 'Scene', 0xa407: 'Gain', 0xa408: 'Contrast', 0xa409: 'Saturation', 0xa40a: 'Sharpness', 0xa420: 'Image ID', 0xa430: 'Camera owner', 0xa431: 'Camera serial number', 0xa432: 'Lens data', 0xa433: 'Lens maker', 0xa434: 'Lens model', 0xa435: 'Lens serial number' };
const GPS = { 0: 'Version', 1: 'Latitude side', 2: 'Latitude', 3: 'Longitude side', 4: 'Longitude', 5: 'Below sea level', 6: 'Altitude', 7: 'Time (UTC)', 8: 'Satellites', 9: 'Status', 10: 'Mode', 11: 'Precision', 12: 'Speed unit', 13: 'Speed', 14: 'Movement reference', 15: 'Movement direction', 16: 'View reference', 17: 'View direction', 18: 'Map datum', 19: 'Target latitude side', 20: 'Target latitude', 21: 'Target longitude side', 22: 'Target longitude', 23: 'Target direction reference', 24: 'Target direction', 27: 'Method', 29: 'Date (UTC)', 31: 'Position error' };
const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

/** Reads an EXIF block: { groups: [{ name, rows: [[name, value]] }], raw: { group: Map(tag -> values) }, thumb }. */
export function readTiff(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = { groups: [], raw: {}, thumb: null }, seen = new Set();
  let le;
  const u16 = (o) => v.getUint16(o, le), u32 = (o) => v.getUint32(o, le);
  const read = (type, o) => [null, () => v.getUint8(o), null, () => u16(o), () => u32(o), () => [u32(o), u32(o + 4)], () => v.getInt8(o), () => v.getUint8(o), () => v.getInt16(o, le), () => v.getInt32(o, le), () => [v.getInt32(o, le), v.getInt32(o + 4, le)], () => v.getFloat32(o, le), () => v.getFloat64(o, le)][type]();
  const table = (at, name, names) => {
    if (!at || seen.has(at) || at + 2 > b.length) return 0;
    seen.add(at);
    const rows = [], raw = new Map(), n = Math.min(u16(at), 500);
    for (let i = 0; i < n; i++) try {
      const e = at + 2 + i * 12, tag = u16(e), type = u16(e + 2), count = u32(e + 4), size = SIZE[type] * count;
      if (!(size > 0)) continue;
      const o = size <= 4 ? e + 8 : u32(e + 8);
      if (o + size > b.length) continue;
      const values = type === 2 ? utf8(b.subarray(o, o + count)).replace(/\0[\s\S]*$/, '').trim() : count > 64 ? null : Array.from({ length: count }, (_, k) => read(type, o + k * SIZE[type]));
      raw.set(tag, values);
      if (tag === 0x8769 || tag === 0x8825 || tag === 0xa005) continue;
      rows.push([names[tag] ?? `Tag 0x${tag.toString(16)}`, show(names === GPS ? -1 : tag, type, values, count, b.subarray(o, o + size))]);
    } catch { /* one damaged entry: go on with the next */ }
    out.raw[name] = raw;
    if (rows.length) out.groups.push({ name, rows });
    try { return u32(at + 2 + n * 12); } catch { return 0; }
  };
  try {
    le = u16(0) === 0x4949;
    const next = table(u32(4), 'Camera and file', TAGS), main = out.raw['Camera and file'];
    if (main?.has(0x8769)) table(main.get(0x8769)[0], 'Exposure', TAGS);
    if (main?.has(0x8825)) table(main.get(0x8825)[0], 'Position', GPS);
    table(next, 'Hidden preview', TAGS);
    const t = out.raw['Hidden preview'], from = t?.get(0x201)?.[0], size = t?.get(0x202)?.[0];
    if (from && size && from + size <= b.length && b[from] === 0xff && b[from + 1] === 0xd8) out.thumb = b.slice(from, from + size);
  } catch { /* damaged block: keep what was read */ }
  return out;
}

const number = (x) => (Array.isArray(x) ? (x[1] ? x[0] / x[1] : NaN) : x);
const short = (x) => String(Math.round(x * 1e4) / 1e4);
function show(tag, type, values, count, bytes) {
  if (type === 2) return values;
  if (tag === 0x829a && number(values[0]) < 1 && number(values[0]) > 0) return `1/${Math.round(1 / number(values[0]))} s`;
  if (tag === 0x829d) return `f/${short(number(values[0]))}`;
  if (tag === 0x920a) return `${short(number(values[0]))} mm`;
  if (tag === 0x112) return ['', 'normal', 'mirrored', 'turned 180°', 'mirrored, turned 180°', 'mirrored, turned 90°', 'turned 90° right', 'mirrored, turned 90°', 'turned 90° left'][values[0]] ?? String(values[0]);
  if (type === 7 || type === 1) {
    const s = text(bytes, 0, 200).replace(/^(ASCII|UNICODE)\0+/, '').replace(/\0+$/, '');
    return /^[\x20-\x7e]+$/.test(s) ? s : count <= 8 ? [...bytes].join(' ') : `${count.toLocaleString('en')} bytes of raw data`;
  }
  return values ? values.slice(0, 12).map((x) => short(number(x))).join(', ') + (count > 12 ? ' …' : '') : `${count.toLocaleString('en')} values`;
}

/** When the photo was taken, by the camera's clock: {text: "2026:05:04 13:14:15", offset: "+02:00"}. The offset is often missing. */
export function takenAt(tiff) {
  const e = tiff?.raw.Exposure, text = e?.get(0x9003), offset = e?.get(0x9011);
  if (typeof text !== 'string' || !toUTC(text)) return null;
  return { text, offset: /^[+-]\d\d:\d\d$/.test(offset ?? '') ? offset : null };
}

/** Position, height, direction and time from the EXIF block, as far as they are there. */
export function position(tiff) {
  const g = tiff?.raw.Position;
  if (!g) return null;
  const angle = (tag, ref, negative) => { const p = g.get(tag)?.map(number); return p?.length === 3 ? (p[0] + p[1] / 60 + p[2] / 3600) * (g.get(ref) === negative ? -1 : 1) : NaN; };
  const lat = angle(2, 1, 'S'), lon = angle(4, 3, 'W'), one = (tag) => number(g.get(tag)?.[0]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (!lat && !lon)) return null;
  return { lat, lon, altitude: one(6) * (g.get(5)?.[0] === 1 ? -1 : 1), heading: one(17), error: one(31) };
}

const LUMA = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const ZIGZAG = Array.from({ length: 64 }, (_, i) => i).sort((a, b) => { const s = (i) => (i >> 3) + (i & 7), d = s(a) - s(b); return d || (s(a) % 2 ? a - b : b - a); });

/** Compares a brightness table with the usual JPEG one: { quality, exact }. */
export function jpegQuality(table) {
  let best = { quality: 0, off: Infinity };
  for (let q = 1; q <= 100; q++) {
    const s = q < 50 ? 5000 / q : 200 - 2 * q;
    const off = LUMA.reduce((sum, x, i) => sum + Math.abs(Math.max(1, Math.min(255, Math.floor((x * s + 50) / 100))) - table[i]), 0);
    if (off < best.off) best = { quality: q, off };
  }
  return { quality: best.quality, exact: best.off === 0 };
}

/** Structure of a JPEG file, or null for other files. */
export function readJpeg(b) {
  const parts = jpegParts(b);
  if (!parts.length) return null;
  const out = { parts, comments: [], tables: [], after: 0 };
  for (const { marker, body } of parts) {
    if (marker === 0xfe) out.comments.push(utf8(body));
    if (marker === 0xd9) out.after = body.length;
    if (marker >= 0xc0 && marker <= 0xc2) {
      out.kind = marker === 0xc2 ? 'progressive' : 'baseline';
      const s = body[7]; out.sampling = body[5] !== 3 ? 'black and white or special' : s === 0x22 ? '4:2:0 (colour at half resolution)' : s === 0x21 ? '4:2:2 (colour at half width)' : s === 0x11 ? '4:4:4 (full colour)' : `${s >> 4}x${s & 15}`;
    }
    if (marker === 0xdb) for (let at = 0; at < body.length;) {
      const wide = body[at] >> 4, id = body[at] & 15, table = new Array(64).fill(0);
      for (let k = 0; k < 64; k++) table[ZIGZAG[k]] = wide ? (body[at + 1 + 2 * k] << 8) | body[at + 2 + 2 * k] : body[at + 1 + k];
      out.tables.push({ id, table }); at += 1 + 64 * (wide ? 2 : 1);
    }
  }
  const main = out.tables.find((t) => t.id === 0);
  if (main) Object.assign(out, jpegQuality(main.table));
  return out;
}

/** Readable text anywhere in the file. */
export function strings(b, least = 8, most = 3000) {
  const out = [];
  for (let i = 0, from = 0; i <= b.length && out.length < most; i++)
    if (i === b.length || b[i] < 0x20 || b[i] > 0x7e) { if (i - from >= least) out.push(text(b, from, Math.min(i, from + 2000))); from = i + 1; }
  return out;
}

/** Editing notes (XMP) as rows. */
function readXmp(s) {
  const rows = new Map(), plain = (x) => x.replace(/&(amp|lt|gt|quot|apos);/g, (_, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[n]);
  for (const [, n, v] of s.matchAll(/\s([\w-]+:[\w-]+)="([^"]{1,300})"/g)) if (!/^(xmlns|rdf|x|xml):/.test(n)) rows.set(n, plain(v));
  for (const [, n, v] of s.matchAll(/<([\w-]+:[\w-]+)[^<>]*>\s*(?:<rdf:\w+>\s*<rdf:li[^<>]*>)?([^<>]{1,300})</g)) if (!/^(rdf|x):/.test(n) && v.trim()) rows.set(n, plain(v.trim()));
  return [...rows].slice(0, 200);
}

/** Content Credentials (C2PA): is there a signed history, and what does it name? The signature is NOT checked. */
function readCredentials(parts, blocks) {
  let data = parts.filter((p) => p.marker === 0xeb && starts(p.body, 'JP')).map((p) => p.body);
  if (!data.length) data = blocks.filter((c) => c.name === 'caBX' || c.name === 'C2PA').map((c) => c.body);
  if (!data.length) return null;
  const all = data.flatMap((d) => strings(d, 5)), joined = all.join('\n');
  return { bytes: data.reduce((s, d) => s + d.length, 0), labels: [...new Set(joined.match(/c2pa\.[a-z][\w.-]*/g) ?? [])], lines: [...new Set(all.filter((s) => /[a-z]{4}/i.test(s) && s.length < 200))].slice(0, 60) };
}

/** Everything at once. */
export function readPhotoFile(b) {
  const jpeg = readJpeg(b), parts = jpeg?.parts ?? [], blocks = chunks(b), notes = [];
  let exif = parts.find((p) => p.marker === 0xe1 && starts(p.body, 'Exif\0\0'))?.body.subarray(6) ?? blocks.find((c) => c.name === 'eXIf' || c.name === 'EXIF')?.body;
  if (exif && starts(exif, 'Exif\0\0')) exif = exif.subarray(6);
  const XMP = 'http://ns.adobe.com/xap/1.0/\0';
  let xmp = parts.find((p) => p.marker === 0xe1 && starts(p.body, XMP))?.body.subarray(XMP.length) ?? blocks.find((c) => c.name === 'XMP ')?.body;
  for (const c of blocks) {
    if (c.name === 'iTXt' && starts(c.body, 'XML:com.adobe.xmp')) xmp = c.body;
    if (c.name === 'tEXt') { const cut = c.body.indexOf(0); notes.push([text(c.body, 0, cut), text(c.body, cut + 1, cut + 2000)]); }
  }
  const tiff = exif ? readTiff(exif) : null, groups = [...(tiff?.groups ?? [])];
  if (notes.length) groups.push({ name: 'Text in the file', rows: notes });
  if (xmp) { const rows = readXmp(utf8(xmp)); if (rows.length) groups.push({ name: 'Editing notes (XMP)', rows }); }
  return { kind: jpeg ? 'JPEG' : blocks.length ? (starts(b, 'RIFF') ? 'WebP' : 'PNG') : 'unknown', groups, position: position(tiff), taken: takenAt(tiff), thumb: tiff?.thumb ?? null, turn: tiff?.raw['Camera and file']?.get(0x112)?.[0] ?? 1, jpeg, credentials: readCredentials(parts, blocks) };
}
