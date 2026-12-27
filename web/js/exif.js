// Reads the few photo facts we need from a JPEG: GPS position, compass direction, zoom.
export function readExif(buffer) {
  const v = new DataView(buffer), out = {};
  try {
    if (v.getUint16(0) !== 0xffd8) return out;
    let at = 2;
    while (at < v.byteLength - 4) {
      const marker = v.getUint16(at), size = v.getUint16(at + 2);
      if (marker === 0xffe1 && v.getUint32(at + 4) === 0x45786966) return parse(v, at + 10, out);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
      at += 2 + size;
    }
  } catch { /* damaged metadata: go on without it */ }
  return out;
}

function parse(v, base, out) {
  const le = v.getUint16(base) === 0x4949, u16 = (o) => v.getUint16(base + o, le), u32 = (o) => v.getUint32(base + o, le);
  const fraction = (o) => u32(o) / (u32(o + 4) || 1);
  const table = (o) => {
    const t = new Map();
    for (let i = 0, n = u16(o); i < n; i++) t.set(u16(o + 2 + i * 12), o + 2 + i * 12);
    return t;
  };
  const main = table(u32(4));
  if (main.has(0x8769)) {
    const exif = table(u32(main.get(0x8769) + 8));
    if (exif.has(0xa405)) out.focal35 = u16(exif.get(0xa405) + 8) || undefined;
  }
  if (main.has(0x8825)) {
    const gps = table(u32(main.get(0x8825) + 8));
    const angle = (tag, ref, negative) => {
      if (!gps.has(tag) || !gps.has(ref)) return undefined;
      const o = u32(gps.get(tag) + 8), d = fraction(o) + fraction(o + 8) / 60 + fraction(o + 16) / 3600;
      return String.fromCharCode(v.getUint8(base + gps.get(ref) + 8)) === negative ? -d : d;
    };
    const lat = angle(2, 1, 'S'), lon = angle(4, 3, 'W');
    if (Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon)) Object.assign(out, { lat, lon });
    if (gps.has(0x11)) out.heading = fraction(u32(gps.get(0x11) + 8));
  }
  return out;
}
