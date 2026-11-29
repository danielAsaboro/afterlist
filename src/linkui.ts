/**
 * The "Connect a device on this Wi-Fi" dialog. Two QR codes (each also shown as text that can be typed or read
 * aloud), then three check words, then an explicit Send. Status changes are announced; nothing expires.
 */
import { answer, offer, qrSvg, receive, scan, send, words, type Peer } from './link';
import { cleanName, type Bundle } from './handoff';
import { grouped } from './signal';

export interface LinkHost {
  name(): string;
  setName(n: string): void;
  bundle(): Bundle;
  /** Takes in another device's photos and list; returns how many photos were new. */
  take(b: Bundle): number;
  /** Bytes that went to one of the household's own devices over this Wi-Fi. */
  handed(to: string, bytes: number): void;
  announce(s: string): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  for (const k of kids) if (k) e.append(k);
  return e;
};
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function openLink(dlg: HTMLDialogElement, host: LinkHost) {
  const body = dlg.querySelector<HTMLElement>('.link-body')!;
  let peer: Peer | null = null;
  let stopCam: (() => void) | null = null;
  let other = 'the other device';
  let watchdog = 0;

  const cleanup = () => {
    stopCam?.(); stopCam = null;
    clearTimeout(watchdog);
    peer?.pc.close(); peer = null;
  };
  dlg.addEventListener('close', cleanup, { once: true });
  dlg.querySelector<HTMLButtonElement>('.link-close')!.onclick = () => dlg.close();

  /** Each step replaces the dialog body and puts focus on its heading, so a screen reader reads the new step. */
  const step = (title: string | Node, ...kids: (Node | null | false)[]) => {
    stopCam?.(); stopCam = null;
    const h = el('h3', { tabIndex: -1, className: 'link-step' }, title);
    body.replaceChildren(h, ...kids.filter(Boolean) as Node[]);
    h.focus();
  };

  const fail = (why: string) => {
    cleanup();
    const again = el('button', { type: 'button', className: 'primary' }, 'Start again');
    again.addEventListener('click', start);
    step('These devices didn’t connect', el('p', {}, why), again);
    host.announce(`Not connected. ${why}`);
  };

  const showCode = (code: string, label: string) => {
    const text = el('p', { className: 'code-text' }, grouped(code));
    const copy = el('button', { type: 'button' }, 'Copy');
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(code); host.announce('Code copied.'); } catch { host.announce('Couldn’t copy. Select the code instead.'); }
    });
    return el('div', { className: 'code' },
      qrSvg(code, label),
      el('details', {}, el('summary', {}, 'Show the code as text'), text, copy));
  };

  /** Camera plus a typed fallback; either way ends in `use(code)`. */
  const reader = (use: (code: string) => Promise<void>) => {
    const video = el('video', { className: 'scan-video' });
    video.setAttribute('aria-hidden', 'true');
    const camStatus = el('p', { className: 'muted' });
    const input = el('textarea', { id: 'link-code', rows: 3, spellcheck: false, autocomplete: 'off' });
    input.setAttribute('autocapitalize', 'characters');
    const go = el('button', { type: 'submit', className: 'primary' }, 'Connect');
    const form = el('form', { className: 'type-code' }, el('label', { htmlFor: 'link-code' }, 'Or type the code'), input, go);
    let busy = false;
    const run = async (code: string) => {
      if (busy) return;
      busy = true;
      go.setAttribute('aria-disabled', 'true');
      try { await use(code); } catch (e) { host.announce((e as Error).message); camStatus.textContent = (e as Error).message; } finally { busy = false; go.removeAttribute('aria-disabled'); }
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); if (input.value.trim()) void run(input.value); });
    void (async () => {
      try {
        camStatus.textContent = 'Point the camera at the code on the other screen.';
        stopCam = await scan(video, (code) => { host.announce('Code read.'); void run(code); });
      } catch (e) {
        video.hidden = true;
        camStatus.textContent = (e as Error).name === 'NotAllowedError' ? 'No camera access. Type the code instead.' : (e as Error).message;
      }
    })();
    return el('div', { className: 'reader' }, video, camStatus, form);
  };

  /** Connection up: say who, show the check words, offer Send. */
  const connected = (p: Peer) => {
    clearTimeout(watchdog);
    const w = words(p.pc);
    // Photos that came from the other device are not offered back to it.
    const b = () => { const x = host.bundle(); return { ...x, photos: x.photos.filter((p) => !p.photo.id.startsWith(`${other}:`)) }; };
    const progress = el('progress', { max: 1, value: 0 });
    progress.setAttribute('aria-label', 'Transfer');
    progress.hidden = true;
    const status = el('p', { className: 'muted' });
    const sendBtn = el('button', { type: 'button', className: 'primary' });
    const label = () => { const x = b(); sendBtn.hidden = !x.photos.length && !x.list.items.length; sendBtn.textContent =`Send ${plural(x.photos.length, 'photo')} and ${plural(x.list.items.length, 'item')} to ${other}`; };
    label();
    const sayHi = () => { const x = b(); p.dc.send(JSON.stringify({ t: 'hi', name: host.name(), photos: x.photos.length, items: x.list.items.length })); };
    let expect = 0;
    receive(p.dc, {
      hi: (m) => {
        other = cleanName(m.name) || 'the other device';
        expect = m.photos;
        heading.textContent = `Connected to ${other}`;
        label();
        host.announce(`Connected to ${other}.`);
      },
      progress: (got, total) => {
        progress.hidden = false; progress.max = Math.max(total, 1); progress.value = got;
        status.textContent = `Receiving ${got} of ${plural(total, 'photo')} from ${other}`;
        if (got === total || got % 5 === 0) host.announce(status.textContent);
      },
      bundle: (x) => {
        const added = host.take(x);
        status.textContent = `Added ${plural(added, 'photo')} and ${plural(x.list.items.length, 'item')} from ${other}.`;
        host.announce(status.textContent);
        p.dc.send(JSON.stringify({ t: 'got', photos: added, items: x.list.items.length }));
        label();
      },
      got: (m) => {
        status.textContent = `${other} has them: ${plural(m.photos, 'new photo')} and ${plural(m.items, 'item')}.`;
        host.announce(status.textContent);
      },
    }, () => expect);
    sendBtn.addEventListener('click', async () => {
      if (sendBtn.getAttribute('aria-disabled') === 'true') return;
      sendBtn.setAttribute('aria-disabled', 'true');
      const x = b();
      progress.hidden = false; progress.max = Math.max(x.photos.length, 1); progress.value = 0;
      try {
        sayHi();
        const bytes = await send(p.dc, x, (done, total) => {
          progress.value = done;
          status.textContent = `Sending ${done} of ${plural(total, 'photo')} to ${other}`;
          if (done === total || done % 5 === 0) host.announce(status.textContent);
        });
        host.handed(other, bytes);
        status.textContent = `Sent. Waiting for ${other} to confirm…`;
      } catch (e) {
        status.textContent = (e as Error).message;
        host.announce(status.textContent);
      } finally {
        sendBtn.removeAttribute('aria-disabled');
      }
    });
    const heading = el('span', {}, `Connected to ${other}`);
    step(heading,
      el('p', {}, 'Both screens should show the same three words:'),
      el('p', { className: 'check-words' }, w.join(' · ')),
      el('p', { className: 'muted' }, 'If they don’t, close this and start again.'),
      sendBtn, progress, status,
    );
    sayHi();
    p.pc.addEventListener('connectionstatechange', () => {
      if (p.pc.connectionState === 'failed' || p.pc.connectionState === 'closed') { status.textContent = `${other} disconnected.`; host.announce(status.textContent); }
    });
  };

  /** Waits for the channel; on a network that keeps devices apart this never opens, so say so plainly. */
  const await_ = (p: Peer) => {
    p.dc.addEventListener('open', () => connected(p), { once: true });
    p.pc.addEventListener('connectionstatechange', () => { if (p.pc.connectionState === 'failed') fail(apart); });
    watchdog = window.setTimeout(() => { if (p.dc.readyState !== 'open') fail(apart); }, 30_000);
  };
  const apart = 'They can’t reach each other on this Wi-Fi. Some networks keep devices apart: try a phone’s hotspot, or Share list to another device as a file.';

  const starter = async () => {
    step('Making a code…');
    try {
      const p = await offer();
      peer = p;
      const next = el('button', { type: 'button', className: 'primary' }, 'Next: read the other device’s code');
      next.addEventListener('click', () => {
        step('Now read the code on the other device', reader(async (code) => { await p.accept(code); step('Connecting…'); await_(p); }));
      });
      step('On the other device, choose Scan a code and point it here',
        showCode(p.code, `Pairing code for Afterlist on ${host.name()}`), next);
    } catch (e) { fail((e as Error).message); }
  };

  const joiner = () => {
    step('Point this device at the code on the other screen', reader(async (code) => {
      const p = await answer(code);
      peer = p;
      await_(p);
      step('Now show this code to the other device', showCode(p.code, `Reply code for Afterlist on ${host.name()}`), el('p', { className: 'muted' }, 'Waiting for the other device…'));
      host.announce('Code read. Now show this screen to the other device.');
    }));
  };

  function start() {
    cleanup();
    const name = el('input', { id: 'link-name', value: host.name(), autocomplete: 'off' });
    name.addEventListener('change', () => { const n = cleanName(name.value); if (n) host.setName(n); name.value = host.name(); });
    const first = el('button', { type: 'button', className: 'primary' }, 'Show a code');
    first.addEventListener('click', () => void starter());
    const second = el('button', { type: 'button' }, 'Scan a code');
    second.addEventListener('click', joiner);
    step('Both devices need Afterlist open and the same Wi-Fi',
      el('p', { className: 'muted' }, 'Nothing goes through the internet.'),
      el('label', { className: 'field', htmlFor: 'link-name' }, 'Name of this device'), name,
      el('div', { className: 'link-choices' }, first, second));
  }

  start();
  dlg.showModal();
}
