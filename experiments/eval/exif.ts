/** Minimal EXIF reader for JPEG: capture time, place, camera, orientation. No dependencies; runs in node and the browser. */
export interface Exif { takenAt?: string; lat?: number; lon?: number; make?: string; model?: string; orientation?: number }

export function readExif(buf: Uint8Array): Exif {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint16(0) !== 0xffd8) return {};
  let o = 2;
  while (o + 4 < buf.length) {
    if (buf[o] !== 0xff) return {};
    const marker = buf[o + 1], len = dv.getUint16(o + 2);
    if (marker === 0xe1 && String.fromCharCode(...buf.subarray(o + 4, o + 10)) === 'Exif\0\0') return tiff(dv, o + 10);
    if (marker === 0xda) return {};
    o += 2 + len;
  }
  return {};
}

function tiff(dv: DataView, t: number): Exif {
  const le = dv.getUint16(t) === 0x4949;
  const u16 = (p: number) => dv.getUint16(t + p, le), u32 = (p: number) => dv.getUint32(t + p, le);
  const str = (p: number, n: number) => { let s = ''; for (let i = 0; i < n; i++) { const c = dv.getUint8(t + p + i); if (!c) break; s += String.fromCharCode(c); } return s.trim(); };
  const ifd = (p: number) => {
    const m = new Map<number, { type: number; n: number; at: number }>();
    if (!p || t + p + 2 > dv.byteLength) return m;
    const k = u16(p);
    for (let i = 0; i < k; i++) {
      const e = p + 2 + i * 12, type = u16(e + 2), n = u32(e + 4);
      const size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 } as Record<number, number>)[type] ?? 1;
      m.set(u16(e), { type, n, at: size * n > 4 ? u32(e + 8) : e + 8 });
    }
    return m;
  };
  const ascii = (m: Map<number, any>, tag: number) => { const e = m.get(tag); return e ? str(e.at, e.n) : undefined; };
  const rat = (at: number, i: number) => u32(at + i * 8) / (u32(at + i * 8 + 4) || 1);
  const ifd0 = ifd(u32(4));
  const out: Exif = {};
  out.make = ascii(ifd0, 0x010f);
  out.model = ascii(ifd0, 0x0110);
  const or = ifd0.get(0x0112); if (or) out.orientation = u16(or.at);
  const ex = ifd0.get(0x8769);
  if (ex) {
    const m = ifd(u32(ex.at));
    const d = ascii(m, 0x9003) ?? ascii(m, 0x9004) ?? ascii(ifd0, 0x0132);
    const off = ascii(m, 0x9011);
    if (d && /^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d/.test(d)) out.takenAt = d.slice(0, 10).replace(/:/g, '-') + 'T' + d.slice(11, 19) + (off && /^[+-]\d\d:\d\d$/.test(off) ? off : '');
  } else {
    const d = ascii(ifd0, 0x0132);
    if (d && /^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d/.test(d)) out.takenAt = d.slice(0, 10).replace(/:/g, '-') + 'T' + d.slice(11, 19);
  }
  const gp = ifd0.get(0x8825);
  if (gp) {
    const g = ifd(u32(gp.at));
    const la = g.get(0x2), lo = g.get(0x4);
    if (la && lo && la.n === 3 && lo.n === 3) {
      const dms = (at: number) => rat(at, 0) + rat(at, 1) / 60 + rat(at, 2) / 3600;
      out.lat = dms(la.at) * (ascii(g, 0x1) === 'S' ? -1 : 1);
      out.lon = dms(lo.at) * (ascii(g, 0x3) === 'W' ? -1 : 1);
      if (!Number.isFinite(out.lat) || !Number.isFinite(out.lon) || (out.lat === 0 && out.lon === 0)) { delete out.lat; delete out.lon; }
    }
  }
  return out;
}
