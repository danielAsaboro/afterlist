/**
 * Same Wi-Fi link: the connection setup travels only as a QR code (or the same code typed),
 * so no signalling server, no STUN and no TURN ever see a byte. Pure functions, unit-tested.
 *
 * A code carries just what WebRTC needs to reach the other device on this network:
 * ICE username/password, the DTLS certificate fingerprint (pins who we talk to) and host candidates.
 */

/** No STUN (would tell Google our public IP), no TURN (would relay every byte). Guarded by a test. */
export const RTC_CONFIG: RTCConfiguration = { iceServers: [] };

export interface Cand { addr: string; port: number }
export interface Signal {
  kind: 'offer' | 'answer';
  setup: 'actpass' | 'active' | 'passive';
  ufrag: string;
  pwd: string;
  /** SHA-256 certificate fingerprint, 32 bytes. */
  fp: Uint8Array;
  cands: Cand[];
}

const VERSION = 1;
const SETUPS = ['actpass', 'active', 'passive'] as const;
/** Candidates kept per code: enough for one or two network interfaces, short enough to type. */
export const MAX_CANDS = 2;
const UUID_LOCAL = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** Only UDP host candidates on this network: a relayed or server-reflexive one would mean a server was asked. */
export function hostCandidates(sdp: string): Cand[] {
  const out: Cand[] = [];
  for (const line of sdp.split(/\r?\n/)) {
    const m = /^a=candidate:\S+ \d+ (udp|tcp) \d+ (\S+) (\d+) typ (\S+)/i.exec(line);
    if (!m || m[1].toLowerCase() !== 'udp' || m[4] !== 'host') continue;
    const addr = m[2], port = Number(m[3]);
    if (!UUID_LOCAL.test(addr) && !IPV4.test(addr)) continue; // IPv6 left out to keep the code short.
    if (!out.some((c) => c.addr === addr && c.port === port)) out.push({ addr, port });
  }
  // mDNS names first: they are what browsers hand out, and they keep the local IP private.
  return out.sort((a, b) => Number(UUID_LOCAL.test(b.addr)) - Number(UUID_LOCAL.test(a.addr))).slice(0, MAX_CANDS);
}

export function fromSdp(sdp: string, kind: Signal['kind']): Signal {
  const get = (re: RegExp) => re.exec(sdp)?.[1];
  const ufrag = get(/^a=ice-ufrag:(\S+)/m), pwd = get(/^a=ice-pwd:(\S+)/m);
  const fpHex = get(/^a=fingerprint:sha-256 ([0-9A-F:]+)/im);
  const setup = (get(/^a=setup:(\S+)/m) ?? (kind === 'offer' ? 'actpass' : 'active')) as Signal['setup'];
  if (!ufrag || !pwd || !fpHex) throw new Error('This browser’s connection details are incomplete');
  const fp = Uint8Array.from(fpHex.split(':').map((h) => parseInt(h, 16)));
  if (fp.length !== 32) throw new Error('Unexpected certificate fingerprint');
  return { kind, setup: SETUPS.includes(setup) ? setup : 'active', ufrag, pwd, fp, cands: hostCandidates(sdp) };
}

/** A minimal data-channel-only SDP for the other side, rebuilt from a code. */
export function toSdp(s: Signal): string {
  const fp = [...s.fp].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':');
  return [
    'v=0',
    'o=- 1 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${s.ufrag}`,
    `a=ice-pwd:${s.pwd}`,
    `a=fingerprint:sha-256 ${fp}`,
    `a=setup:${s.setup}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
    ...s.cands.map((c, i) => `a=candidate:${i + 1} 1 udp ${2113937151 - i} ${c.addr} ${c.port} typ host generation 0`),
    'a=end-of-candidates',
    '',
  ].join('\r\n');
}

// ---------- binary packing ----------

const ascii = (s: string) => {
  if (!/^[\x21-\x7e]{1,255}$/.test(s)) throw new Error('Unexpected characters in connection details');
  return [s.length, ...[...s].map((c) => c.charCodeAt(0))];
};

export function pack(s: Signal): Uint8Array {
  const out: number[] = [VERSION, (s.kind === 'answer' ? 1 : 0) | (SETUPS.indexOf(s.setup) << 1), ...ascii(s.ufrag), ...ascii(s.pwd), ...s.fp, s.cands.length];
  for (const c of s.cands) {
    const u = UUID_LOCAL.exec(c.addr), v4 = IPV4.exec(c.addr);
    if (u) out.push(0, ...hexBytes(u.slice(1).join('')));
    else if (v4) out.push(1, ...v4.slice(1).map(Number));
    else throw new Error('Unsupported address');
    out.push(c.port >> 8, c.port & 255);
  }
  return Uint8Array.from(out);
}

export function unpack(b: Uint8Array): Signal {
  let i = 0;
  const need = (n: number) => { if (i + n > b.length) throw new Error('That code is too short. Check it and try again.'); };
  const byte = () => { need(1); return b[i++]; };
  const take = (n: number) => { need(n); const r = b.slice(i, i + n); i += n; return r; };
  const str = () => String.fromCharCode(...take(byte()));
  if (byte() !== VERSION) throw new Error('That code is from a different version of Afterlist');
  const flags = byte();
  const kind = flags & 1 ? 'answer' : 'offer';
  const setup = SETUPS[(flags >> 1) & 3];
  if (!setup) throw new Error('That code is damaged');
  const ufrag = str(), pwd = str(), fp = take(32);
  const n = byte();
  const cands: Cand[] = [];
  for (let k = 0; k < n; k++) {
    const t = byte();
    let addr: string;
    if (t === 0) {
      const h = [...take(16)].map((x) => x.toString(16).padStart(2, '0')).join('');
      addr = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}.local`;
    } else if (t === 1) addr = [...take(4)].join('.');
    else throw new Error('That code is damaged');
    const [hi, lo] = take(2);
    cands.push({ addr, port: (hi << 8) | lo });
  }
  if (i !== b.length) throw new Error('That code is damaged');
  return { kind, setup, ufrag, pwd, fp, cands };
}

const hexBytes = (h: string) => h.match(/../g)!.map((x) => parseInt(x, 16));

// ---------- human text: Crockford Base32 (no I, L, O, U; look-alikes accepted when typed) ----------

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function toBase32(b: Uint8Array): string {
  let bits = 0, acc = 0, out = '';
  for (const x of b) {
    acc = (acc << 8) | x; bits += 8;
    while (bits >= 5) { out += B32[(acc >> (bits - 5)) & 31]; bits -= 5; }
    acc &= (1 << bits) - 1;
  }
  if (bits) out += B32[(acc << (5 - bits)) & 31];
  return out;
}

export function fromBase32(text: string): Uint8Array {
  const clean = text.toUpperCase().replace(/[\s\-_.]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
  let bits = 0, acc = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const v = B32.indexOf(ch);
    if (v < 0) throw new Error(`“${ch}” isn’t part of a code. Check it and try again.`);
    acc = (acc << 5) | v; bits += 5;
    if (bits >= 8) { out.push((acc >> (bits - 8)) & 255); bits -= 8; acc &= (1 << bits) - 1; }
  }
  return Uint8Array.from(out);
}

/** Code as shown: groups of four, easier to read aloud and to type. */
export const grouped = (code: string) => code.match(/.{1,4}/g)?.join(' ') ?? '';

export const encode = (s: Signal) => toBase32(pack(s));
export const decode = (text: string) => unpack(fromBase32(text));

// ---------- check words ----------

/** Short, distinct, easy to say. Both screens show the same three when they are talking to each other. */
export const WORDS = [
  'apple', 'anchor', 'banjo', 'basket', 'beach', 'bird', 'blanket', 'boat',
  'bread', 'bridge', 'candle', 'carrot', 'castle', 'cherry', 'cloud', 'comet',
  'cookie', 'daisy', 'desert', 'dragon', 'drum', 'eagle', 'engine', 'feather',
  'forest', 'garden', 'ginger', 'guitar', 'hammer', 'harbor', 'honey', 'island',
  'jacket', 'kettle', 'ladder', 'lemon', 'lion', 'magnet', 'melon', 'mirror',
  'monkey', 'needle', 'ocean', 'orange', 'panda', 'pencil', 'pepper', 'piano',
  'pillow', 'planet', 'pocket', 'rabbit', 'river', 'rocket', 'saddle', 'shell',
  'silver', 'spoon', 'tiger', 'tomato', 'tunnel', 'violin', 'window', 'zebra',
] as const;

/** The same words on both devices: computed from both certificate fingerprints, whichever order. */
export function checkWords(a: Uint8Array, b: Uint8Array): string[] {
  const [x, y] = [a, b].sort((p, q) => { for (let i = 0; i < 32; i++) if (p[i] !== q[i]) return p[i] - q[i]; return 0; });
  // FNV-1a over both, then three 6-bit words.
  let h = 0x811c9dc5;
  for (const v of [...x, ...y]) { h ^= v; h = Math.imul(h, 0x01000193) >>> 0; }
  return [0, 6, 12].map((s) => WORDS[(h >>> s) & 63]);
}

/** The fingerprint of our own side, read from the local description. */
export const fingerprintOf = (sdp: string) => fromSdp(sdp, 'offer').fp;
