/**
 * Same Wi-Fi link, browser side: a WebRTC data channel set up from QR codes only.
 * RTC_CONFIG has no ICE servers, so the devices can only reach each other directly on this network;
 * nothing is relayed and no server is asked for anything. Loaded only when the owner opens the link.
 */
import qrcode from 'qrcode-generator';
import { RTC_CONFIG, checkWords, decode, encode, fingerprintOf, fromSdp, toSdp } from './signal';
import { CHUNK, base64ToBytes, bytesToBase64, type Bundle, type Msg, type WirePhoto } from './handoff';

export interface Peer {
  pc: RTCPeerConnection;
  dc: RTCDataChannel;
  /** This side's code, to show as a QR code and as text. */
  code: string;
}

function channel(pc: RTCPeerConnection) {
  // Negotiated on both sides with the same id: no in-band announcement, opens as soon as DTLS is up.
  const dc = pc.createDataChannel('afterlist', { negotiated: true, id: 0, ordered: true });
  dc.binaryType = 'arraybuffer';
  return dc;
}

/** With no ICE servers gathering only lists this device's own addresses, so it finishes quickly. */
function gathered(pc: RTCPeerConnection) {
  return new Promise<void>((res) => {
    if (pc.iceGatheringState === 'complete') return res();
    const t = setTimeout(res, 3000);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
}

const localCode = (pc: RTCPeerConnection, kind: 'offer' | 'answer') => {
  const s = fromSdp(pc.localDescription!.sdp, kind);
  if (!s.cands.length) throw new Error('This device isn’t on a Wi-Fi network the other device can reach');
  return encode(s);
};

/** The device that starts shows its code first. */
export async function offer(): Promise<Peer & { accept(answerCode: string): Promise<void> }> {
  const pc = new RTCPeerConnection(RTC_CONFIG);
  const dc = channel(pc);
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  return {
    pc, dc, code: localCode(pc, 'offer'),
    async accept(answerCode) {
      const s = decode(answerCode);
      if (s.kind !== 'answer') throw new Error('That’s a starting code. On the other device, choose Scan a code.');
      await pc.setRemoteDescription({ type: 'answer', sdp: toSdp(s) });
    },
  };
}

/** The other device scans the first code and answers with its own. */
export async function answer(offerCode: string): Promise<Peer> {
  const s = decode(offerCode);
  if (s.kind !== 'offer') throw new Error('That’s a reply code. Scan the code shown by the device you started on.');
  const pc = new RTCPeerConnection(RTC_CONFIG);
  const dc = channel(pc);
  await pc.setRemoteDescription({ type: 'offer', sdp: toSdp(s) });
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc);
  return { pc, dc, code: localCode(pc, 'answer') };
}

/** Three words from both certificates: the same on both screens when nothing sits in between. */
export function words(pc: RTCPeerConnection): string[] {
  return checkWords(fingerprintOf(pc.localDescription!.sdp), fingerprintOf(pc.remoteDescription!.sdp));
}

// ---------- transfer ----------

async function room(dc: RTCDataChannel) {
  if (dc.bufferedAmount < 1 << 20) return;
  dc.bufferedAmountLowThreshold = 256 * 1024;
  await new Promise<void>((res, rej) => {
    dc.addEventListener('bufferedamountlow', () => res(), { once: true });
    dc.addEventListener('close', () => rej(new Error('The other device disconnected')), { once: true });
  });
}

/** Sends everything; returns the bytes that went over the link. */
export async function send(dc: RTCDataChannel, b: Bundle, progress: (done: number, total: number) => void): Promise<number> {
  let sent = 0;
  const msg = (m: Msg) => { const s = JSON.stringify(m); dc.send(s); sent += s.length; };
  for (const [n, x] of b.photos.entries()) {
    const bytes = base64ToBytes(x.jpeg);
    await room(dc);
    msg({ t: 'photo', photo: x.photo, size: bytes.length });
    for (let i = 0; i < bytes.length; i += CHUNK) {
      await room(dc);
      dc.send(bytes.slice(i, i + CHUNK));
    }
    sent += bytes.length;
    progress(n + 1, b.photos.length);
  }
  await room(dc);
  msg({ t: 'list', list: b.list });
  msg({ t: 'done', photos: b.photos.length, items: b.list.items.length });
  return sent;
}

export interface Handlers {
  hi(m: Extract<Msg, { t: 'hi' }>): void;
  progress(got: number, total: number): void;
  bundle(b: Bundle): void;
  got(m: Extract<Msg, { t: 'got' }>): void;
}

/** Reads what the other device sends: photo headers, their bytes, the list, done. */
export function receive(dc: RTCDataChannel, h: Handlers, total = () => 0) {
  let photos: Bundle['photos'] = [];
  let list: Bundle['list'] | null = null;
  let cur: { photo: WirePhoto; size: number; parts: Uint8Array[]; got: number } | null = null;
  dc.addEventListener('message', (e) => {
    if (typeof e.data !== 'string') {
      if (!cur) return;
      const part = new Uint8Array(e.data as ArrayBuffer);
      cur.parts.push(part);
      cur.got += part.length;
      if (cur.got >= cur.size) {
        const all = new Uint8Array(cur.size);
        let o = 0;
        for (const p of cur.parts) { all.set(p, o); o += p.length; }
        photos.push({ photo: cur.photo, jpeg: bytesToBase64(all) });
        cur = null;
        h.progress(photos.length, total());
      }
      return;
    }
    let m: Msg;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'hi') h.hi(m);
    else if (m.t === 'photo') cur = { photo: m.photo, size: m.size, parts: [], got: 0 };
    else if (m.t === 'list') list = m.list;
    else if (m.t === 'got') h.got(m);
    else if (m.t === 'done' && list) {
      h.bundle({ photos, list });
      photos = []; list = null;
    }
  });
}

// ---------- QR codes ----------

/** The code as a QR code. Drawn as SVG elements, dark on light whatever the theme, with a quiet zone. */
export function qrSvg(code: string, label: string): SVGSVGElement {
  const q = qrcode(0, 'M');
  q.addData(code, 'Alphanumeric');
  q.make();
  const n = q.getModuleCount(), m = 4, size = n + m * 2;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.classList.add('qr');
  const bg = document.createElementNS(NS, 'rect');
  bg.setAttribute('width', String(size)); bg.setAttribute('height', String(size)); bg.setAttribute('fill', '#fff');
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d); path.setAttribute('fill', '#000');
  svg.append(bg, path);
  return svg;
}

/** Reads a QR code from the camera on this device. Resolves with its text; `stop()` releases the camera. */
export async function scan(video: HTMLVideoElement, found: (text: string) => void): Promise<() => void> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('The camera isn’t available here. Type the code instead.');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  const jsQR = (await import('jsqr')).default;
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  let live = true;
  const stop = () => { live = false; clearInterval(t); stream.getTracks().forEach((k) => k.stop()); video.srcObject = null; };
  const t = setInterval(() => {
    if (!live || video.readyState < 2) return;
    const w = video.videoWidth, hgt = video.videoHeight;
    const k = Math.min(1, 640 / Math.max(w, hgt)); // small frames keep old phones responsive
    canvas.width = Math.round(w * k); canvas.height = Math.round(hgt * k);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const r = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' });
    if (r?.data && /^[0-9A-Z]{40,}$/.test(r.data)) { stop(); found(r.data); }
  }, 250);
  return stop;
}
