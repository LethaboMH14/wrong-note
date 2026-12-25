import './official.css';
import type { Finding, SavedMedicine, OfficialPage } from '../core/saved.ts';
import { LANG, SAFETY, SOURCE, standing, saysExactly, slipOf } from './words.ts';
import { dateWords } from './table-data.ts';

export type OfficialOptions = { medicine: SavedMedicine; finding: Finding; from?: DOMRect; onClose?(): void };
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
}
function detail(p: OfficialPage, full = false) {
  const frame = node('span');
  frame.className = full ? 'original' : 'enlargement';
  const img = node('img');
  img.alt = LANG[p.lang] + ' · page ' + p.page;
  img.src = '/' + p.image;
  frame.append(img);
  if (p.mark) {
    const [x, y, w, h] = p.mark,
      ring = node('i');
    if (full)
      Object.assign(ring.style, {
        left: 100 * x - 1 + '%',
        top: 100 * y - 0.6 + '%',
        width: 100 * w + 2 + '%',
        height: 100 * h + 1.2 + '%',
      });
    else {
      Object.assign(img.style, {
        transform: 'translate(-' + 100 * (x + w / 2) + '%, -' + 100 * (y + h / 2) + '%)',
      });
      ring.style.width = 'calc(var(--zoom) * ' + w + ' + 16px)';
    }
    frame.append(ring);
  }
  img.onerror = () => {
    frame.className = 'missing';
    frame.textContent = 'Page image unavailable. Try the official PDF.';
  };
  return frame;
}
export function proofStrip(o: OfficialOptions) {
  const p = o.finding.pages[0];
  if (!p?.mark || !p.image) return null;
  const b = node('button');
  b.className = 'proof-button';
  b.append(detail(p), node('span', LANG[p.lang] + ' · page ' + p.page + '   ↗'));
  b.setAttribute('aria-label', 'Compare the original pages for ' + o.medicine.name);
  b.onclick = () => openOfficial(o);
  return b;
}
export function openOfficial(o: OfficialOptions) {
  const { medicine: m, finding: f } = o,
    d = node('dialog'),
    close = node('button', 'Close'),
    title = node('h2', m.name);
  d.className = 'official';
  title.id = 'page-title';
  d.setAttribute('aria-labelledby', title.id);
  const head = node('header'),
    body = node('section');
  head.append(title, node('p', saysExactly(m, f)), close);
  d.append(
    head,
    node(
      'p',
      slipOf(m, f) +
        '. ' +
        standing(f) +
        ' ' +
        SOURCE +
        ' Archive checked on ' +
        dateWords(m.checkedAt) +
        '. Current PDFs may differ.',
    ),
    body,
    node('p', SAFETY),
  );
  for (const p of f.pages) {
    const figure = node('figure'),
      cap = node('figcaption'),
      a = node('a', 'Official PDF ↗');
    a.href = p.pdf;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.setAttribute('aria-label', 'Open official ' + LANG[p.lang] + ' PDF, page ' + p.page);
    cap.append(node('strong', LANG[p.lang] + ' · ' + p.page), a);
    figure.append(cap);
    if (p.mark && p.image) figure.append(detail(p));
    figure.append(
      node(
        'small',
        LANG[p.lang] + ' · page ' + p.page + ' · File dated ' + (dateWords(m.pdf[p.lang]?.modified) ?? 'unknown'),
      ),
    );
    if (p.image) figure.append(detail(p, true));
    else figure.append(node('p', 'No saved picture.'));
    body.append(figure);
  }
  const from = document.activeElement;
  close.onclick = () => d.close();
  d.onclose = () => {
    d.remove();
    if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
    o.onClose?.();
  };
  document.querySelector('#view')?.append(d);
  if (!d.isConnected) document.body.append(d);
  d.showModal();
  close.focus();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    body.animate(
      [
        { opacity: 0, transform: 'translateY(22px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 340, easing: 'ease-out' },
    );
  return { close: () => d.close() };
}
