import { describe, expect, it } from 'vitest';
import { RTC_CONFIG, checkWords, decode, encode, fromBase32, fromSdp, grouped, hostCandidates, pack, toBase32, toSdp, unpack, type Signal } from './signal';

const FP = 'A1:B2:C3:D4:E5:F6:07:18:29:3A:4B:5C:6D:7E:8F:90:01:12:23:34:45:56:67:78:89:9A:AB:BC:CD:DE:EF:F0';
const chromeOffer = [
  'v=0',
  'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'a=extmap-allow-mixed',
  'a=msid-semantic: WMS',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 0.0.0.0',
  'a=candidate:1467250027 1 udp 2122260223 3c8a1f2e-5b6d-4e7f-8a9b-0c1d2e3f4a5b.local 54400 typ host generation 0 network-id 1',
  'a=candidate:1467250028 1 tcp 1518280447 3c8a1f2e-5b6d-4e7f-8a9b-0c1d2e3f4a5b.local 9 typ host tcptype active generation 0',
  'a=candidate:842163049 1 udp 1686052607 203.0.113.9 54400 typ srflx raddr 0.0.0.0 rport 0 generation 0',
  'a=candidate:3 1 udp 41885439 198.51.100.7 3478 typ relay raddr 203.0.113.9 rport 54400',
  'a=candidate:4 1 udp 2122194687 192.168.1.23 54401 typ host generation 0',
  'a=candidate:5 1 udp 2122129151 fe80::1 54402 typ host generation 0',
  'a=ice-ufrag:Zq9x',
  'a=ice-pwd:k3J8sLm2Qw0pVt7Rn5Yb1Xc4',
  'a=ice-options:trickle',
  `a=fingerprint:sha-256 ${FP}`,
  'a=setup:actpass',
  'a=mid:0',
  'a=sctp-port:5000',
  'a=max-message-size:262144',
  '',
].join('\r\n');

describe('no server ever sees the connection', () => {
  it('asks no STUN or TURN server', () => {
    expect(RTC_CONFIG.iceServers).toEqual([]);
    expect(Object.keys(RTC_CONFIG)).toEqual(['iceServers']);
  });

  it('keeps only UDP host candidates on this network, mDNS names first', () => {
    expect(hostCandidates(chromeOffer)).toEqual([
      { addr: '3c8a1f2e-5b6d-4e7f-8a9b-0c1d2e3f4a5b.local', port: 54400 },
      { addr: '192.168.1.23', port: 54401 },
    ]);
  });
});

describe('codes', () => {
  it('round-trips an offer through bytes, text and back into SDP the other browser accepts', () => {
    const s = fromSdp(chromeOffer, 'offer');
    expect(s).toMatchObject({ kind: 'offer', setup: 'actpass', ufrag: 'Zq9x', pwd: 'k3J8sLm2Qw0pVt7Rn5Yb1Xc4' });
    const back = decode(encode(s));
    expect(back).toEqual(s);
    const sdp = toSdp(back);
    expect(sdp).toContain(`a=fingerprint:sha-256 ${FP}`);
    expect(sdp).toContain('a=candidate:1 1 udp 2113937151 3c8a1f2e-5b6d-4e7f-8a9b-0c1d2e3f4a5b.local 54400 typ host');
    expect(sdp).not.toMatch(/srflx|relay|203\.0\.113/);
    expect(fromSdp(sdp, 'offer')).toEqual(s);
  });

  it('keeps answers apart from offers', () => {
    const s: Signal = { ...fromSdp(chromeOffer, 'answer'), setup: 'active' };
    expect(unpack(pack(s))).toMatchObject({ kind: 'answer', setup: 'active' });
  });

  it('stays short enough for a small QR code', () => {
    // Version 6-L alphanumeric holds 255 characters; typical codes are well under that.
    expect(encode(fromSdp(chromeOffer, 'offer')).length).toBeLessThan(180);
  });

  it('accepts a typed code with spaces, dashes, lower case and look-alike letters', () => {
    const code = encode(fromSdp(chromeOffer, 'offer'));
    const typed = grouped(code).toLowerCase().replace(/0/g, 'o').replace(/1/g, 'l').replace(/ /g, ' - ');
    expect(decode(typed)).toEqual(decode(code));
  });

  it('explains a mistyped or cut-off code instead of connecting to something else', () => {
    const code = encode(fromSdp(chromeOffer, 'offer'));
    expect(() => decode(code.slice(0, 30))).toThrow(/too short/);
    expect(() => decode(`${code}!`)).toThrow(/isn’t part of a code/);
    expect(() => decode(`Z${code.slice(1)}`)).toThrow(/different version/);
  });

  it('base32 is lossless for any bytes', () => {
    const b = Uint8Array.from({ length: 77 }, (_, i) => (i * 37 + 11) & 255);
    expect(fromBase32(toBase32(b))).toEqual(b);
  });
});

describe('check words', () => {
  it('are the same on both devices and change when either side changes', () => {
    const a = Uint8Array.from({ length: 32 }, (_, i) => i), b = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);
    expect(checkWords(a, b)).toEqual(checkWords(b, a));
    expect(checkWords(a, b)).toHaveLength(3);
    const c = b.slice(); c[31] ^= 1;
    expect(checkWords(a, c)).not.toEqual(checkWords(a, b));
  });
});
