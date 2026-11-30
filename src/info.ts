import type { Help } from './help';
import { icon } from './icons';

let seq = 0;

/**
 * A small ⓘ that opens one or two plain sentences (the words come from help.ts).
 * Native popover: Escape and a tap outside close it, focus stays on the button, and the text sits right after
 * the button in the page so a screen reader reads it next. The tap target is 44×44 though the glyph is 18.
 * The text is read again on each open, so live values (Remote Config) are never stale.
 */
export function info(get: () => Help): HTMLElement {
  const h = get();
  const id = `info-${++seq}`;
  const pop = document.createElement('div');
  pop.id = id;
  pop.className = 'info-pop';
  pop.setAttribute('popover', '');
  pop.textContent = h.text;

  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'info';
  b.setAttribute('popovertarget', id);
  b.setAttribute('aria-label', `About ${h.topic}`);
  b.append(icon('info', 18));

  // Top-layer popovers don't follow their button, so place it under (or above) the button and close it on scroll.
  const close = () => pop.hidePopover();
  const gutter = 16;
  pop.addEventListener('beforetoggle', (e) => {
    if ((e as ToggleEvent).newState !== 'open') return;
    pop.textContent = get().text;
    const r = b.getBoundingClientRect();
    const w = Math.min(320, window.innerWidth - 2 * gutter);
    pop.style.width = `${w}px`;
    pop.style.left = `${Math.max(gutter, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - gutter - w))}px`;
    pop.style.top = `${r.bottom + 4}px`;
  });
  pop.addEventListener('toggle', (e) => {
    const open = (e as ToggleEvent).newState === 'open';
    b.setAttribute('aria-expanded', String(open));
    if (!open) return window.removeEventListener('scroll', close, true);
    const r = b.getBoundingClientRect();
    if (r.bottom + 4 + pop.offsetHeight > window.innerHeight - gutter) pop.style.top = `${Math.max(gutter, r.top - 4 - pop.offsetHeight)}px`;
    window.addEventListener('scroll', close, { capture: true, once: true });
  });
  b.setAttribute('aria-expanded', 'false');

  const wrap = document.createElement('span');
  wrap.className = 'info-wrap';
  wrap.append(b, pop);
  return wrap;
}
