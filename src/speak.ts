// Read aloud with the device's own speech engine (Web Speech API speechSynthesis): the list or the cover letter.
// Nothing is sent: only voices the browser marks as local are used, so the words never go to a speech service.
// Pure parts here (what is said, which voice); the player is at the bottom. Same rules as Speak.kt and ReadAloud.swift.
import { lineTotal, unitPrice, type Item } from './inventory';

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The name a person would say: the chosen product, else the owner's words, else the kind. */
export const spokenName = (i: Item) => [i.price?.make, i.price?.model].filter(Boolean).join(' ') || i.label || i.kind;

/**
 * The kept list as short sentences, room by room: a summary first, then each room and its items.
 * One utterance per sentence, so Stop is instant and long lists don't hit an engine's length limit.
 */
export function listSpeech(items: Item[]): string[] {
  const kept = items.filter((i) => i.decision === 'keep');
  if (!kept.length) return ['Nothing is kept on the list yet.'];
  const rooms = [...new Set(kept.map((i) => i.room))];
  const priced = kept.filter((i) => unitPrice(i) !== undefined);
  const total = priced.reduce((s, i) => s + lineTotal(i), 0);
  const head = `Your list has ${kept.length} ${kept.length === 1 ? 'line' : 'lines'} in ${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'}.`
    + (priced.length ? ` ${priced.length} priced, ${money(total)} in all.` : ' None priced yet.');
  return [head, ...rooms.flatMap((room) => {
    const here = kept.filter((i) => i.room === room);
    return [`${cap(room)}, ${here.length} ${here.length === 1 ? 'line' : 'lines'}.`, ...here.map((i) => {
      const u = unitPrice(i);
      return `${cap(spokenName(i))}${i.count > 1 ? `, ${i.count} of them` : ''}, ${u === undefined ? 'not priced yet' : money(lineTotal(i))}.`;
    })];
  })];
}

/** The letter as sentences (each at most 220 characters), blank lines dropped. */
export function letterSpeech(text: string): string[] {
  return text.split(/\n+/).map((l) => l.trim()).filter(Boolean)
    .flatMap((p) => p.match(/[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/g) ?? [p])
    .map((s) => s.trim()).filter(Boolean)
    .flatMap((s) => (s.length <= 220 ? [s] : (s.match(/.{1,220}(\s|$)/g) ?? [s]).map((x) => x.trim()).filter(Boolean)));
}

export interface VoiceLike { lang: string; localService: boolean; default?: boolean; name: string }
/** macOS ships joke voices alongside the real ones; never read a claim list in one of them. */
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Fred|Good News|Jester|Junior|Kathy|Organ|Ralph|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/;
/**
 * Only on-device voices, never a joke voice, only the list's language (English).
 * The device's own default voice first (the one the owner chose), then the exact locale, then any English voice.
 */
export function pickVoice<V extends VoiceLike>(voices: V[], lang = 'en-US'): V | undefined {
  const norm = (l: string) => l.toLowerCase().replace('_', '-');
  const base = norm(lang).split('-')[0];
  const rank = (v: V) => !norm(v.lang).startsWith(base) ? 9 : v.default ? 0 : norm(v.lang) === norm(lang) ? 1 : 2;
  return voices.filter((v) => v.localService && !NOVELTY.test(v.name) && rank(v) < 9).sort((a, b) => rank(a) - rank(b))[0];
}

// ---------- player (browser only) ----------
const synth = (): SpeechSynthesis | undefined => (typeof speechSynthesis === 'undefined' ? undefined : speechSynthesis);
let playing: string | null = null;
let onChange: (id: string | null) => void = () => {};
/** Hears which reading is playing (its id), or null when stopped. */
export const onSpeaking = (f: (id: string | null) => void) => { onChange = f; };
export const speakingId = () => playing;

/** Voices load late in some browsers; resolves once they are known (or after a short wait). */
function voices(): Promise<SpeechSynthesisVoice[]> {
  const s = synth();
  if (!s) return Promise.resolve([]);
  const now = s.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((ok) => {
    const done = () => ok(s.getVoices());
    s.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  });
}

/** True when this browser has an on-device voice to read with. */
export async function canSpeak(): Promise<boolean> { return pickVoice(await voices()) !== undefined; }

export function stopSpeaking() {
  synth()?.cancel();
  if (playing !== null) { playing = null; onChange(null); }
}

/** Reads [parts] in order with an on-device voice; throws if there is none (nothing is ever sent to a speech service). */
export async function speak(id: string, parts: string[]): Promise<void> {
  const s = synth();
  const v = pickVoice(await voices());
  if (!s || !v) throw new Error('No voice on this device to read with');
  stopSpeaking();
  playing = id; onChange(id);
  parts.forEach((text, n) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v; u.lang = v.lang;
    if (n === parts.length - 1) u.onend = u.onerror = () => { if (playing === id) { playing = null; onChange(null); } };
    s.speak(u);
  });
}
