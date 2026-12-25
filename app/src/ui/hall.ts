import './hall.css';
import { found } from './found.ts';
import { playClip, playSheet, soundButton } from './sound.ts';
import { LANG, standing, SAFETY, saysExactly } from './words.ts';
import type { SavedMedicine } from '../core/saved.ts';
import type { PaperOptions } from './paper.ts';
import { sheetCopy } from './paper-copy.ts';

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string, text = '') => {
  const e = document.createElement(tag);
  e.className = name;
  e.textContent = text;
  return e;
};
export function warmPaper() {
  const img = new Image();
  img.src = '/img/gallery-' + (innerWidth <= 820 ? 'tall' : 'wide') + '.webp';
}
export function mountPaper(host: HTMLElement, all: SavedMedicine[], opts: PaperOptions) {
  const room = make('section', 'wn-paper hall'),
    title = make('h1', '', 'The paper hall');
  const rail = make('div', 'rail'),
    track = make('div', 'track'),
    list = make('ul', 'index'),
    caption = make('div', 'caption');
  const acts = make('div', 'controls'),
    intro = make('header', ''),
    pick = make('button', 'pull'),
    toggle = make('button', '', 'Plain list');
  const back = make('button', '', 'Back to the table'),
    prev = make('button', '', '←'),
    next = make('button', '', '→');
  back.onclick = () => opts.onBack?.();
  prev.ariaLabel = 'Previous medicine';
  next.ariaLabel = 'Next medicine';
  const findings = all.flatMap((m) => m.findings),
    seen = findings.filter((f) => found.has(f.id)).length;
  const fresh = all.findIndex((m) => m.findings.length && m.findings.every((f) => !found.has(f.id)));
  const choose = fresh >= 0 ? fresh : all.findIndex((m) => m.findings.some((f) => !found.has(f.id)));
  let at = Math.max(0, choose),
    busy = false,
    timer = 0;
  const sheets: HTMLButtonElement[] = [],
    entries: HTMLButtonElement[] = [];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  caption.setAttribute('aria-live', 'polite');
  intro.append(
    title,
    make('p', '', all.length + ' medicines · ' + seen + ' of ' + findings.length + ' differences revealed'),
  );
  const check = make('button', '', 'Check it live');
  check.onclick = () => {
    location.hash = '#/check/' + all[at]!.id;
  };
  acts.append(pick, prev, next, toggle, check, back, soundButton());
  rail.append(track);
  room.append(rail, intro, caption, acts, list, make('p', 'caution', SAFETY));
  host.append(room);
  room.dataset.gl = 'css';
  room.dataset.sheets = String(all.length);
  list.hidden = true;
  function select(i: number, scroll = false) {
    if (busy) return;
    const old = at;
    at = (i + all.length) % all.length;
    const m = all[at]!,
      f = m.findings.find((x) => found.has(x.id)) ?? m.findings[0],
      copy = sheetCopy(m);
    sheets[old]?.removeAttribute('aria-current');
    const sheet = sheets[at]!;
    sheet.setAttribute('aria-current', 'true');
    if (scroll && rail.scrollWidth > rail.clientWidth)
      rail.scrollTo({
        left: sheet.offsetLeft - rail.clientWidth / 2 + sheet.offsetWidth / 2,
        behavior: calm.matches ? 'instant' : 'smooth',
      });
    pick.textContent = 'Pull out ' + m.name;
    caption.replaceChildren(
      make('h2', '', m.name),
      make(
        'p',
        '',
        f
          ? (found.has(f.id) ? saysExactly(m, f) : 'Compare the ' + LANG[f.lang] + ' text.') + ' ' + standing(f)
          : copy.status + '.',
      ),
      make('p', '', copy.counts + (copy.undecided ? ' · ' + copy.undecided : '')),
    );
    if (at !== old) playSheet(at / all.length, null);
  }
  function pull(i: number) {
    if (busy) return;
    select(i);
    busy = true;
    playClip();
    const b = sheets[at]!;
    if (calm.matches || !list.hidden) {
      opts.onPick(all[i]!.id);
      return;
    }
    b.classList.add('pulled');
    timer = window.setTimeout(() => opts.onPick(all[i]!.id), 400);
  }
  all.forEach((m, i) => {
    const b = make('button', 'leaf'),
      txt = make('span', 'micro'),
      name = make('span', 'label', m.name);
    const f = m.findings.find((x) => found.has(x.id));
    b.ariaLabel = 'Open ' + m.name;
    b.dataset.id = m.id;
    b.dataset.state = f ? 'seen' : m.findings.length ? 'warm' : 'clear';
    txt.setAttribute('aria-hidden', 'true');
    txt.textContent = m.passages
      .map((c) => (c.passages.find((p) => p.lang === 'en') ?? c.passages[0])!.text)
      .join('  ');
    b.append(txt, name);
    if (f) b.append(make('span', 'discovery' + (f.printed.length > 6 ? ' identifier' : ''), f.printed));
    const t = i / (all.length - 1),
      u = t * (1.29 - 0.29 * t);
    b.style.cssText = '--x:' + u + ';--i:' + i + ';--a:' + 0.8 * Math.sin(i * 2) + 'deg';
    b.onpointerenter = (e) => {
      if (e.pointerType === 'mouse') select(i);
    };
    b.onfocus = () => select(i, true);
    b.onclick = () => pull(i);
    let y: number | undefined;
    b.onpointerdown = (e) => {
      y = e.clientY;
    };
    b.onpointercancel = () => {
      y = undefined;
    };
    b.onpointerup = (e) => {
      if (y !== undefined && e.clientY - y > 24) pull(i);
      y = undefined;
    };
    b.onkeydown = (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        select(i + (e.key === 'ArrowLeft' ? -1 : 1), true);
        sheets[at]?.focus();
      }
    };
    sheets.push(b);
    track.append(b);
    const li = make('li', ''),
      entry = make('button', 'wn-paper__item'),
      info = sheetCopy(m);
    entry.dataset.id = m.id;
    entry.append(
      make('strong', '', m.name),
      make(
        'span',
        '',
        m.findings.map((x) => saysExactly(m, x) + ' ' + standing(x)).join(' ') || info.status + '.',
      ),
      make('span', '', info.counts + (info.undecided ? ' · ' + info.undecided : '')),
    );
    entry.onclick = () => pull(i);
    li.append(entry);
    list.append(li);
    entries.push(entry);
  });
  pick.onclick = () => pull(at);
  prev.onclick = () => select(at - 1, true);
  next.onclick = () => select(at + 1, true);
  toggle.onclick = () => {
    list.hidden = !list.hidden;
    rail.hidden = caption.hidden = pick.hidden = prev.hidden = next.hidden = !list.hidden;
    room.classList.toggle('listing', !list.hidden);
    toggle.textContent = list.hidden ? 'Plain list' : 'Hanging paper';
    if (list.hidden) select(at, true);
    else entries[0]?.focus({ preventScroll: true });
  };
  select(at, true);
  return {
    destroy() {
      clearTimeout(timer);
      room.remove();
    },
  };
}
