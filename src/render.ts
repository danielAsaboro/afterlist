import type { Block, PageStructure } from './schema';

/** Model output is untrusted: only textContent, never innerHTML. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

const looksNumeric = (s: string) => /^[\s\d.,%$€£+\-−–()]*$/.test(s);

function table(b: Block): HTMLElement {
  const t = el('table');
  if (b.text) t.append(el('caption', b.text));
  const headers = b.headers ?? [];
  const rows = b.rows ?? [];
  if (headers.length) {
    const tr = el('tr');
    for (const h of headers) {
      const th = el('th', h);
      th.scope = 'col';
      tr.append(th);
    }
    t.appendChild(el('thead')).append(tr);
  }
  // First column reads as row labels when it is text and the table has column headers.
  const rowHeaders = headers.length > 1 && rows.length > 0 && rows.every((r) => r[0] && !looksNumeric(r[0]));
  const body = t.appendChild(el('tbody'));
  for (const r of rows) {
    const tr = body.appendChild(el('tr'));
    r.forEach((cell, i) => {
      if (i === 0 && rowHeaders) {
        const th = el('th', cell);
        th.scope = 'row';
        tr.append(th);
      } else tr.append(el('td', cell));
    });
  }
  const wrap = el('div', undefined, 'table-wrap');
  wrap.append(t);
  return wrap;
}

export function renderBlock(b: Block): HTMLElement {
  switch (b.type) {
    case 'heading':
      return el(`h${b.level ?? 2}` as 'h1' | 'h2' | 'h3', b.text);
    case 'paragraph':
      return el('p', b.text);
    case 'list': {
      const l = el(b.ordered ? 'ol' : 'ul');
      for (const item of b.items ?? []) l.append(el('li', item));
      return l;
    }
    case 'table':
      return table(b);
    case 'figure': {
      const f = el('figure');
      const cap = el('figcaption');
      cap.append(el('span', 'Figure: ', 'figure-label'), b.description ?? '');
      f.append(cap);
      return f;
    }
    case 'equation': {
      const p = el('p', undefined, 'equation');
      p.append(el('span', 'Equation: ', 'visually-hidden'), b.text ?? '');
      return p;
    }
  }
}

export function renderPage(page: PageStructure): DocumentFragment {
  const frag = document.createDocumentFragment();
  for (const b of page.blocks) frag.append(renderBlock(b));
  if (!page.blocks.length) frag.append(el('p', 'No readable content found on this page.'));
  return frag;
}
