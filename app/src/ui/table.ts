/// <reference types="vite/client" />
/** Scene 1: one pile of see-through leaflets on a light table. The lamp shines through the pile, so a number that one language prints differently shows as a ghost.
 *  Press it and the pile fans out, one language to a sheet. Press the odd one and the find plays, one thing at a time. */
import './table.css';
import type { Finding, SavedMedicine } from '../core/saved.ts';
import type { Lang } from '../core/types.ts';
import { LANG, SAFETY, SOURCE, capital, countWord, saysExactly, slipOf, standing } from './words.ts';
import { because, checkedLine, dateWords, huntsOf, marksDiffer, mostOf, openingLine, piecesOf, singleOf, sumOf, votesOf, type Cell, type Hunt, type Sheet, type Sum, type Target } from './table-data.ts';
import { found } from './found.ts';
import { chord, noteOf, play, playFind, playRow, playTotals, soundButton, type Note } from './sound.ts';
import { openOfficial, proofStrip } from './official.ts';
import { createLight, inkOf, type Light, type Matrix, type SheetArt } from './table-light.ts';
import { DRAWER, MOVE, Mover, OUT, Spring, type Ease } from './table-motion.ts';

export type TableOptions = { onFound?(finding: Finding): void; onSeeAll?(): void; onLive?(caseId: string): void;
  /** How many other medicines there are, for the words on the main button. */ others?: number;
  /** Draw with page elements only, even where the graphics card could do it. */ plain?: boolean };

// ---- Numbers that belong to the pictures and the look. New pictures: change them here.
const PHOTO = { wide: '/img/table-wide.webp', tall: '/img/table-tall.webp' };
/** The lamp picture, its width as a share of the screen width, and where its middle hangs, measured from the middle of the light: share of width, share of height. */
const LAMP = { src: '/img/lamp.webp', wide: .118, tall: .27, wideAt: [.105, -.205], tallAt: [.4, -.075] } as const;
/** The light: radius as a share of the screen width. */
const LIGHT = { wide: .15, tall: .3 };
/** How the lower sheets stick out of the pile: turn in degrees, then the push to the side and down as shares of the sheet. Only the paper is turned. The print stays straight, so equal numbers fall on each other. */
const CUT = [[-2.6, -.03, -.004], [-5.6, -.052, .004], [-8.8, -.07, .012], [-12.2, -.082, .02], [-15.4, -.09, .03], [-18.4, -.095, .04]] as const;

type Child = Node | string | null | false | undefined;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string | boolean | undefined> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v);
  e.append(...children.filter((x): x is Node | string => !!x));
  return e;
}
const c = (name: string) => `wn-table__${name}`;
/** The number face draws a minus as a hairline, so the sign is set in the sturdier leaflet face. A comma is a hair wider than a point, so it gives that back: then 15,7 falls exactly on 15.7. The text itself is unchanged. */
const printed = (s: string): Child[] => [...s].map((k, i) => i === 0 && /[-\u2011\u2212\u2013]/.test(k) ? h('span', { class: c('minus') }, k) : k === ',' ? h('span', { class: c('comma') }, k) : k);

type Pose = { x: number; y: number; r: number; s: number; alpha: number; ink: number; glow: number; lift: number; through: number };
type Glyph = { ch: string; x: number; w: number };
type Card = { el: HTMLElement; lang: Lang; col: number; buttons: { el: HTMLElement; col: number }[]; w: number; h: number;
  /** The point of the sheet that sits at pose x, y. */ cx: number; cy: number;
  /** Size of the big number, and where each of its signs starts. */ f: number; glyphs: Glyph[]; numW: number;
  /** Paper cut at an angle to its print: middle, size and turn on the sheet. */ paper: { x: number; y: number; w: number; h: number; r: number } | null;
  move: Mover<Pose>; shown: boolean; art: SheetArt | null };
type Box = { x: number; y: number; w: number; h: number };
type Mode = 'pile' | 'fan' | 'found' | 'clear' | 'lost';

const turn = (deg: number) => deg * Math.PI / 180;
function matrixOf(k: Card): Matrix {
  const p = k.move.now, a = Math.cos(turn(p.r)) * p.s, b = Math.sin(turn(p.r)) * p.s;
  return [a, b, -b, a, p.x - a * k.cx + b * k.cy, p.y - b * k.cx - a * k.cy];
}
const times = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const at = (m: Matrix, x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });

export function mountTable(el: HTMLElement, medicine: SavedMedicine, opts: TableOptions = {}): { destroy(): void } {
  const stop = new AbortController(), on = { signal: stop.signal };
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), contrast = matchMedia('(prefers-contrast: more)');
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (f: () => void, ms: number) => { const t = setTimeout(() => { timers.delete(t); f(); }, ms); timers.add(t); };

  const hunts = huntsOf(medicine), hunting = medicine.findings.length > 0 && !!hunts[0]?.targets.length;
  const solved = (x: Hunt) => x.targets.length > 0 && x.targets.every(t => found.has(t.finding.id));
  let nth = Math.max(0,hunts.findIndex(h=>h.targets.length && !solved(h))), hunt: Hunt | undefined = hunts[nth];
  let mode: Mode = 'pile', fanCol = -1, target: Target | null = null, helped = false, touched = false, allLit = contrast.matches;

  // ---- fixed parts of the page
  const said = h('p', { class: c('said'), role: 'status', 'aria-live': 'polite' });
  const words = h('div', { class: c('words') }), hole = h('div', { class: c('hole') }), foot = h('div', { class: c('foot') });
  const panel = h('div', { class: c('panel') }, words, hole, foot);
  const sheets = h('div', { class: c('sheets') }), dim = h('div', { class: c('dim'), 'aria-hidden': 'true' });
  const ghosts = h('div', { class: c('ghosts') }), scene = h('div', { class: c('scene') }, ghosts), lens = h('div', { class: c('lens'), 'aria-hidden': 'true' }, scene);
  const pool = h('div', { class: c('pool'), 'aria-hidden': 'true' });
  const stage = h('div', { class: c('stage') }, sheets, lens, dim, pool);
  const gap = h('div', { class: c('gap'), 'aria-hidden': 'true' }), call = h('p', { class: c('call'), 'aria-hidden': 'true' }), slip = h('div', { class: c('slip'), 'aria-hidden': 'true' });
  const lampImage = h('img', { src: LAMP.src, alt: '', draggable: 'false' });
  const lamp = h('div', { class: c('lamp'), 'aria-hidden': 'true' }, lampImage), shade = h('div', { class: c('shade'), 'aria-hidden': 'true' });
  const top = h('div', { class: c('top') }, gap, call, shade, lamp, slip);
  const ground = h('div', { class: c('ground'), 'aria-hidden': 'true' }), glass = h('canvas', { class: c('glass'), 'aria-hidden': 'true' });
  const root = h('section', { class: 'wn-table', 'aria-label': `${medicine.name} on the light table` }, ground, glass, stage, panel, top, said);
  el.append(root);

  // ---- size of things
  let W = 0, H = 0, tall = false, R: Box = { x: 0, y: 0, w: 0, h: 0 }, body = 26, lampW = 180;
  let pile: Card[] = [], fan: Card[] = [], light: Light | null = null, drawn: Card[] = [];
  const isTall = () => matchMedia('(max-width: 820px), (max-height:500px) and (max-width:1000px)').matches;
  const px = (n: number) => `${n.toFixed(2)}px`;
  const vars = (e: HTMLElement, o: Record<string, string | number>) => { for (const [k, v] of Object.entries(o)) e.style.setProperty(`--${k}`, typeof v === 'number' ? px(v) : v); };

  function size() {
    tall = isTall(); W = root.clientWidth; root.classList.toggle('is-tall', tall);
    const vh = innerHeight; H = tall ? Math.max(root.clientHeight, 1) : Math.max(vh, 480);
    body = tall ? 18 : Math.min(30, Math.max(18, Math.min(W * .0172, H * .031)));
    const hb = hole.getBoundingClientRect(), rb = root.getBoundingClientRect(), fb = foot.getBoundingClientRect();
    R = tall ? { x: 0, y: hb.top - rb.top, w: W, h: hb.height } : { x: W * .385, y: H * .035, w: W * .6, h: H * .945 };
    light?.resize();
    if (tall && mode !== 'found') R.h += Math.max(0, fb.height - 8);
    lampW = W * (tall ? LAMP.tall : LAMP.wide);
    vars(root, { body, lamp: lampW, vw: W, vh: H, reach: radius() });
  }
  const radius = () => W * (tall ? LIGHT.tall : LIGHT.wide);
  const pose = (p: Partial<Pose> = {}): Pose => ({ x: 0, y: 0, r: 0, s: 1, alpha: 1, ink: 1, glow: 0, lift: 0, through: 0, ...p });
  const card = (e: HTMLElement, lang: Lang, col: number, buttons: Card['buttons']): Card =>
    ({ el: e, lang, col, buttons, w: 0, h: 0, cx: 0, cy: 0, f: 0, glyphs: [], numW: 0, paper: null, move: new Mover(pose()), shown: true, art: null });

  // ---- the pile: every language on the same grid
  const id = (() => { let n = 0; return () => `wn-t${++n}`; })();
  function pileCard(s: Sheet, row: number): Card {
    const buttons: Card['buttons'] = [], name = id();
    const cellOf = (k: Cell | null, col: number) => {
      if (!k) return null;
      const after = id(), n = hunting && row === 0 ? h('button', { type: 'button', class: `${c('number')} num`, 'aria-describedby': `${name} ${after}` }, ...printed(k.text)) : h('span', { class: `${c('number')} num` }, ...printed(k.text));
      buttons.push({ el: n, col });
      return h('span', { class: c('cell'), 'data-col': String(col) },
        h('span', { class: c('figure') }, k.pre && h('span', { class: c('pre') }, k.pre), k.loose && h('span', { class: `${c('loose')} num` }, k.loose), n, k.unit && h('span', { class: c('unit') }, k.unit)),
        h('span', { class: c('after'), id: after }, k.after));
    };
    const e = h('article', { class: `${c('card')} is-pile${row ? '' : ' is-top'}`, 'aria-label': `${LANG[s.lang]} leaflet`, style: `z-index:${20 - row}` }, h('span', { class: c('paper') }),
      h('span', { class: c('lang'), id: name }, LANG[s.lang]),
      h('p', { class: c('print'), lang: s.lang }, h('span', { class: c('lead') }, h('span', {}, s.lead)), ...s.cells.map(cellOf), s.tail && h('span', { class: c('tail') }, h('span', {}, s.tail))));
    return card(e, s.lang, -1, buttons);
  }
  function makePile() {
    pile = hunt ? hunt.sheets.map(pileCard) : []; fan = []; fanCol = -1;
    sheets.replaceChildren(...pile.map(k => k.el));
    ghosts.replaceChildren(...pile.slice(1).map(k => { const g = k.el.querySelector(`.${c('print')}`)!.cloneNode(true) as HTMLElement; g.querySelectorAll('[id]').forEach(x => x.removeAttribute('id')); g.removeAttribute('lang'); g.classList.add('is-ghost'); return g; }));
  }
  const most = (cards: Card[], pick: string, f: (e: HTMLElement) => number) => Math.max(0, ...cards.flatMap(k => [...k.el.querySelectorAll<HTMLElement>(pick)].map(f)));

  function layPile() {
    if (!hunt || !pile.length) return;
    const n = hunt.cols.length, w = tall ? W - 6 : W * .53, ht = tall ? R.h + 26 : H * .905, pad = tall ? 16 : W * .03, low = tall ? foot.offsetHeight + 24 : H * .03;
    const all = [root, ...pile.map(k => k.el)]; all.forEach(e => vars(e, { fw: w, fh: ht, pad }));
    pile.forEach(k => { k.el.style.transform = 'none'; });
    for (let i = 0; i < n; i++) vars(root, { [`f${i}`]: 100, [`w${i}`]: w / 2 });
    const em = hunt.cols.map((_, i) => most(pile, `[data-col="${i}"] .${c('figure')}`, e => e.offsetWidth) / 100), long = em.map(x => x > 3.4);
    const rows: number[][] = [];
    for (let i = 0; i < n; i++) { const last = rows.at(-1); if (!tall && n > 2 && last?.length === 1 && !long[i] && !long[last[0]!]) last.push(i); else rows.push([i]); }
    const colGap = pad * .55, half = (w - pad * 2 - colGap) / 2, full = w - pad * 2 - (tall ? 8 : 0);
    const roomOf = (row: number[]) => row.length > 1 || (!tall && n > 2 && !long[row[0]!]) ? half : full, beside = (i: number) => tall && !long[i];
    rows.forEach(row => row.forEach(i => vars(root, { [`w${i}`]: roomOf(row) - 6 })));
    const headH = Math.max(most(pile, `.${c('lead')}`, e => e.offsetHeight), body * 1.2), tailH = most(pile, `.${c('tail')}`, e => e.offsetHeight);
    const wordsH = rows.map(row => Math.max(0, ...row.map(i => beside(i) ? 0 : most(pile, `[data-col="${i}"] .${c('after')}`, e => e.offsetHeight))));
    const y0 = (tall ? 12 : H * .032) + headH + (tall ? 2 : H * .012), air = tall ? 4 : H * .018;
    const room = ht - low - tailH - y0, base = (room - wordsH.reduce((a, b) => a + b, 0) - air * rows.length) / rows.length / 1.03, cap = (tall ? .16 : .27) * H;
    const f = hunt.cols.map((_, i) => Math.min(Math.max(30,base), cap, (beside(i) ? w * .56 : roomOf(rows.find(r => r.includes(i))!)) / em[i]!));
    const used = rows.reduce((s, row, r) => s + Math.max(...row.map(i => f[i]!)) * 1.03 + wordsH[r]! + air, 0), spare = Math.max(0, room - used) / rows.length;
    let y = y0 + Math.min(spare, 24) / 2;
    const side = Math.max(...hunt.cols.map((_, i) => beside(i) ? em[i]! * f[i]! : 0));
    rows.forEach((row, r) => {
      const big = Math.max(...row.map(i => f[i]!));
      row.forEach((i, j) => {
        const x = pad + (tall ? 8 : 0) + j * (half + colGap), fy = y + (big - f[i]!) * .86;
        const wx = beside(i) ? x + side + 12 : x + 3, wy = beside(i) ? y + big * .09 : y + big * 1.03;
        vars(root, { [`x${i}`]: x, [`y${i}`]: fy, [`f${i}`]: f[i]!, [`wx${i}`]: wx, [`wy${i}`]: wy, [`w${i}`]: beside(i) ? w - wx - 14 : roomOf(row) - 6, [`wm${i}`]: beside(i) ? big * 1.02 : 400 });
      });
      y += big * 1.03 + wordsH[r]! + air + spare;
    });
    vars(root, { ty: y - spare * .4 });
    pile.forEach((k, row) => {
      k.w = w; k.h = ht; k.cx = w / 2; k.cy = ht / 2; k.f = f[0]!; k.art = null;
      const [r, dx, dy] = CUT[Math.max(0, row - 1) % CUT.length]!, many = Math.min(1, 4 / Math.max(1, pile.length - 1));
      k.paper = row === 0 ? null : tall ? { x: w / 2 + dx * w * .5, y: ht / 2 + dy * ht, w: w * 1.0, h: ht * 1.02, r: r * .42 } : { x: w / 2 + dx * w * 1.25 * many, y: ht / 2 + dy * ht, w: w * .985, h: ht * .985, r: r * many };
      const p = k.el.querySelector<HTMLElement>(`.${c('paper')}`)!;
      Object.assign(p.style, k.paper ? { width: px(k.paper.w), height: px(k.paper.h), left: px(k.paper.x - k.paper.w / 2), top: px(k.paper.y - k.paper.h / 2), transform: `rotate(${k.paper.r}deg)` } : { width: px(w), height: px(ht), left: '0', top: '0', transform: 'none' });
    });
  }
  const pilePose = (): Partial<Pose> => tall ? { x: W / 2 + 12, y: R.y + R.h / 2 + 12, r: -.9, s: 1 } : { x: W * .688, y: H * .51, r: 1.4, s: 1 };

  // ---- the fan: one number, one sheet for each language
  function makeFan(col: number) {
    fan.forEach(k => k.el.remove()); fanCol = col;
    fan = hunt!.sheets.flatMap(s => {
      const o = singleOf(hunt!, s.lang, col); if (!o) return [];
      const name = id(), after = id();
      const n = h('button', { type: 'button', class: `${c('number')} num`, 'aria-describedby': `${name} ${after}` }, ...printed(o.text));
      const e = h('article', { class: `${c('card')} is-fan`, 'aria-label': `${LANG[s.lang]} leaflet` }, h('span', { class: c('paper') }), h('span', { class: c('lang'), id: name }, LANG[s.lang]),
        h('p', { class: c('print'), lang: s.lang }, h('span', { class: c('before') }, h('span', {}, o.before.length > 27 ? '…'+o.before.slice(-24) : o.before)),
          h('span', { class: c('figure') }, o.loose && h('span', { class: `${c('loose')} num` }, o.loose), n, o.unit && h('span', { class: c('unit') }, o.unit)), h('span', { class: c('after'), id: after }, h('span', {}, o.after.length > 35 ? o.after.slice(0,31).replace(/\s+\S*$/, '') + '…' : o.after))));
      return [card(e, s.lang, col, [{ el: n, col }])];
    });
    fan.forEach((k, i) => { k.el.style.zIndex = String(30 + i); });
    sheets.append(...fan.map(k => k.el));
  }
  let spots: { x: number; y: number; r: number }[] = [];
  function layFan() {
    if (!fan.length) return;
    fan.forEach(k => { k.el.style.transform = 'none'; vars(k.el, { f: 100 }); });
    const n = fan.length, em = most(fan, `.${c('figure')}`, e => e.offsetWidth) / 100, line = body * 1.2, area = tall ? { ...R, h: mode === 'found' ? Math.max(360, R.h) : R.h - foot.offsetHeight - 4, y: R.y + 4 } : R;
    let best = { f: 0, cols: 1, cw: 0, ch: 0 };
    for (const cols of tall ? [1] : [1, 2]) {
      const cw = area.w / cols, ch = area.h / Math.ceil(n / cols), long = em > 3.4;
      const f = tall ? Math.min(ch / (long ? 1.5 : 1.04), area.w * (long ? .86 : .5) / em, H * .2) : cols === 1 ? Math.min((ch - line * 1.1) / 1.04, cw * .66 / em, H * .3) : Math.min((ch - line * 2.3) / 1.04, cw * .8 / em, H * .3);
      if (f > best.f) best = { f, cols, cw, ch };
    }
    const { f, cols, cw, ch } = best, kind = tall ? em > 3.4 ? 'd' : 'c' : cols === 1 ? 'b' : 'a', pad = tall ? 14 : body * 1.1, numW = em * f;
    const wide = kind === 'a' ? cw * 1.1 : kind === 'b' ? cw * .97 : W + 8, ny = kind === 'c' ? 6 : kind === 'd' ? line + 4 : pad * .7 + line;
    const high = kind === 'a' ? ny + f * 1.04 + line * 1.2 + pad * 1.6 : kind === 'b' ? ny + f * 1.2 + pad : ny + f * 1.04 + (tall ? 34 : 0);
    const ax = kind === 'a' ? pad + 4 : kind === 'b' ? pad + numW + body * .9 : kind === 'c' ? pad + numW + 12 : pad + 90, ay = kind === 'a' ? ny + f * 1.03 : kind === 'b' ? ny + f * .16 : kind === 'c' ? ny + f * .1 + line : 3;
    fan.forEach(k => {
      k.el.dataset.kind = kind; vars(k.el, { f, fw: wide, fh: high, pad, nx: pad, ny, ax, ay, aw: wide - ax - pad });
      k.w = wide; k.h = high; k.f = f; k.art = null;
      const o = k.el.getBoundingClientRect(), b = k.buttons[0]!.el, r = b.getBoundingClientRect();
      k.cx = pad + numW * .5; k.cy = ny + f * .487; k.numW = r.width; k.glyphs = glyphsOf(b, o);
    });
    const a = cols === 2 ? Math.floor(n / 2) : 0;
    spots = fan.map((_, i) => {
      if (tall) return { x: k0().cx + 4 + (i % 2 ? 5 : -3), y: area.y + ch * (i + .5) + (kind === 'd' ? 8 : 0), r: [-1.6, 1.1, -.7, 1.5, -1.2, .8, -1][i % 7]! };
      if (cols === 1) return { x: area.x + k0().cx + (area.w - wide) / 2 + (i - (n - 1) / 2) * W * .006, y: area.y + ch * (i + .55), r: [-1.4, 1.2, -.6, 1.6, -1, .9, -1.3][i % 7]! };
      const left = i < a, rows = left ? a : n - a, j = left ? i : i - a, y = area.y + area.h * (j + .5) / rows;
      return left ? { x: area.x + cw * .47, y: y + (a < n - a ? 0 : -H * .012), r: -7.5 + j * 3 } : { x: area.x + cw * 1.49, y: y + H * .008, r: 2 + j * 1.3 };
    });
    function k0() { return fan[0]!; }
  }
  /** Where each sign of a number starts on its sheet. Spaces are left out. */
  function glyphsOf(b: HTMLElement, o: DOMRect): Glyph[] {
    const out: Glyph[] = [], walk = document.createTreeWalker(b, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let t = walk.nextNode(); t; t = walk.nextNode()) for (let i = 0; i < (t.textContent ?? '').length; i++) {
      range.setStart(t, i); range.setEnd(t, i + 1); const r = range.getBoundingClientRect(), ch = t.textContent![i]!;
      if (ch.trim()) out.push({ ch: /[-\u2011\u2212\u2013]/.test(ch) ? '-' : ch, x: r.left - o.left, w: r.width });
    }
    return out;
  }

  // ---- one clock for everything that moves
  const glow = new Mover({ dim: 0, power: 1, all: allLit ? 1 : 0, lamp: 1 });
  let frame = 0, last = 0, quick = false, story: { start: number; steps: [number, () => void][]; next: number } | null = null;
  const wake = () => { if (!frame && !stop.signal.aborted) { last = performance.now(); frame = requestAnimationFrame(tick); } };
  /** Moves a sheet. With less motion, places change at once and only light and print fade. */
  function go(k: Card, to: Partial<Pose>, ms = 0, ease: Ease = OUT, wait = 0) {
    const now = performance.now() + (quick ? 0 : wait);
    if (quick || ms <= 0) k.move.go(to, now, 0);
    else if (calm.matches) { const { x, y, r, s, lift, ...soft } = to; k.move.go({ x, y, r, s, lift } as Partial<Pose>, now, 0); k.move.go(soft, now, 200); }
    else k.move.go(to, now, ms, ease);
    wake();
  }
  const shine = (to: Partial<typeof glow.now>, ms: number, wait = 0) => { glow.go(to, performance.now() + (quick ? 0 : wait), quick ? 0 : calm.matches ? Math.min(ms, 200) : ms); wake(); };
  function tell(steps: [number, () => void][]) { story = { start: performance.now(), steps, next: 0 }; root.dataset.scene = 'on'; wake(); }
  function skip() {
    if (!story) return; const { steps, next } = story; story = null; quick = true;
    pile.concat(fan).forEach(k => k.move.end()); glow.end(); steps.slice(next).forEach(s => s[1]()); pile.concat(fan).forEach(k => k.move.end()); glow.end();
    quick = false; delete root.dataset.scene; wake();
  }
  function tick(now: number) {
    frame = 0; const dt = Math.max(0, (now - last) / 1000); last = now; let busy = false;
    if (story) { while (story && story.next < story.steps.length && now - story.start >= story.steps[story.next]![0]) story.steps[story.next++]![1](); if (story && story.next >= story.steps.length) { story = null; delete root.dataset.scene; } else busy = true; }
    for (const k of pile) busy = k.move.step(now) || busy; for (const k of fan) busy = k.move.step(now) || busy;
    busy = glow.step(now) || busy; busy = swing(dt) || busy;
    paint();
    if (busy && !frame && !stop.signal.aborted) frame = requestAnimationFrame(tick);
  }

  // ---- the lamp. `aim` is where the light is sent; the light itself trails behind it on a stiffer spring; the head leans with speed.
  const aim = { x: new Spring(0, 170, 22), y: new Spring(0, 170, 22) }, beam = { x: new Spring(0, 900, 56), y: new Spring(0, 900, 56) }, lean = new Spring(0, 120, 11);
  let held = false, speed = { x: 0, y: 0, at: 0 };
  function swing(dt: number): boolean {
    const was = beam.x.x, wasY = beam.y.x;
    if (calm.matches) { for (const s of [aim.x, aim.y]) s.set(s.to); beam.x.set(aim.x.x); beam.y.set(aim.y.x); lean.set(0); }
    else {
      aim.x.step(dt); aim.y.step(dt); beam.x.to = aim.x.x; beam.y.to = aim.y.x; beam.x.step(dt); beam.y.step(dt);
      const gx = beam.x.x - aim.x.x, gy = beam.y.x - aim.y.x, g = Math.hypot(gx, gy), most = tall ? 40 : 70; if (g > most) { beam.x.x = aim.x.x + gx * most / g; beam.y.x = aim.y.x + gy * most / g; }
      if (held && performance.now() - speed.at > 60) speed.x = speed.y = 0;
      lean.to = Math.max(-12, Math.min(12, (held ? speed.x : aim.x.v) * .01)); lean.step(dt);
    }
    if (dt > 0) hear(Math.hypot(beam.x.x - was, beam.y.x - wasY) / dt);
    return !(aim.x.still && aim.y.still && beam.x.still && beam.y.still && lean.still) || held;
  }
  const bounds = () => tall ? { l: 20, r: W - 20, t: R.y + 10, b: R.y + R.h - 20 } : { l: 30, r: W - 20, t: 20, b: H - 20 };
  function send(x: number, y: number, jump = false) {
    const b = bounds(); x = Math.min(b.r, Math.max(b.l, x)); y = Math.min(b.b, Math.max(b.t, y));
    if (jump) { aim.x.set(x); aim.y.set(y); if (quick || calm.matches) { beam.x.set(x); beam.y.set(y); } } else { aim.x.to = x; aim.y.to = y; }
    wake();
  }

  // ---- putting it all on the screen
  function paint() {
    const r = radius(), lx = beam.x.x, ly = beam.y.x, g = glow.now;
    for (const k of pile.concat(fan)) {
      const p = k.move.now, live = k.shown && p.alpha > .004; k.el.style.visibility = live ? '' : 'hidden'; if (!live) continue;
      k.el.style.transform = `matrix(${matrixOf(k).map(v => +v.toFixed(5)).join(',')})`; k.el.style.opacity = p.alpha.toFixed(3);
      k.el.style.setProperty('--ink-on', (k.paper && !light ? Math.max(g.all * .5, 0) * p.ink : p.ink).toFixed(3)); k.el.style.setProperty('--glow-on', p.glow.toFixed(3)); k.el.style.setProperty('--lift', p.lift.toFixed(3));
    }
    const topCard = pile[0], hx = tall && mode === 'fan' ? W - lampW * .04 : Math.min(W - lampW * .12, aim.x.x + W * (tall ? .67 : .16)), hy = Math.max(tall ? R.y + 22 : 24, aim.y.x + H * (tall ? -.075 : -.25));
    lens.style.transform = `translate3d(${(lx - r).toFixed(1)}px,${(ly - r).toFixed(1)}px,0)`; scene.style.transform = `translate3d(${(r - lx).toFixed(1)}px,${(r - ly).toFixed(1)}px,0)`;
    pool.style.transform = `translate3d(${lx.toFixed(1)}px,${ly.toFixed(1)}px,0) translate(-50%,-50%)`; pool.style.opacity = g.power.toFixed(3);
    if (topCard) { ghosts.style.transform = `matrix(${matrixOf(topCard).map(v => +v.toFixed(5)).join(',')})`; ghosts.style.opacity = (topCard.move.now.ink * topCard.move.now.alpha * (1 - g.all)).toFixed(3); }
    dim.style.opacity = g.dim.toFixed(3); root.style.setProperty('--all-on', g.all.toFixed(3));
    lamp.style.transform = `translate3d(${hx.toFixed(1)}px,${hy.toFixed(1)}px,0) translate(-50%,-50%) rotate(${lean.x.toFixed(2)}deg)`; lamp.style.opacity = shade.style.opacity = g.lamp.toFixed(3);
    shade.style.transform = `translate3d(${hx.toFixed(1)}px,${hy.toFixed(1)}px,0) translate(-50%,-50%)`;
    if (light) light.draw({
      sheets: drawn.map(k => { const p = k.move.now, m = matrixOf(k), q = k.paper; const a = q ? Math.cos(turn(q.r)) : 1, b = q ? Math.sin(turn(q.r)) : 0;
        return { m: q ? times(m, [a, b, -b, a, q.x - a * q.w / 2 + b * q.h / 2, q.y - b * q.w / 2 - a * q.h / 2]) : m, alpha: k.shown ? p.alpha : 0, lift: p.lift, through: p.through, glow: p.glow, ink: p.ink }; }),
      lamp: { x: lx, y: ly, r, power: g.power }, dim: g.dim, all: g.all });
  }

  // ---- the light builder's canvas. Until it is ready, or without WebGL, the sheets above are the picture.
  const ratio = () => Math.min(2, devicePixelRatio || 1);
  function artOf(k: Card, most: number): SheetArt {
    if (k.art) return k.art;
    const t = k.el.style.transform, v = k.el.style.visibility; k.el.style.transform = 'none'; k.el.style.visibility = '';
    const scale = Math.min(3, ratio() * most), flat = inkOf(k.el, { scale, hot: k.col >= 0 ? k.buttons.map(b => b.el) : [] }); k.el.style.transform = t; k.el.style.visibility = v;
    if (!k.paper) return k.art = flat;
    const q = k.paper, ink = h('canvas'), s = flat.ink.width / Math.max(1, flat.w); ink.width = Math.round(q.w * s); ink.height = Math.round(q.h * s);
    const d = ink.getContext('2d')!; d.fillStyle = '#000'; d.fillRect(0, 0, ink.width, ink.height); d.scale(s, s); d.translate(q.w / 2, q.h / 2); d.rotate(-turn(q.r)); d.translate(-q.x, -q.y); d.drawImage(flat.ink, 0, 0, flat.w, flat.h);
    return k.art = { ink, w: q.w, h: q.h };
  }
  function hand() { if (!light) return; drawn = mode === 'pile' || mode === 'clear' ? [...pile].reverse() : fan; light.setSheets(drawn.map(k => artOf(k, k.col >= 0 ? 1.4 : 1))); }
  async function lightUp() {
    if (opts.plain || contrast.matches || !hunt) return;
    try {
      const made = await createLight(glass, { photo: tall ? PHOTO.tall : PHOTO.wide, onLost: () => { light = null; root.classList.remove('has-light'); paint(); } });
      if (stop.signal.aborted) { made?.destroy(); return; }
      if (!made) return;
      light = made; root.classList.add('has-light'); light.resize(); hand(); paint();
    } catch (e) { light = null; root.classList.remove('has-light'); console.warn('The light table is drawn without WebGL.', e); }
  }

  // ---- finding things on the screen
  const spotOf = (k: Card, b: HTMLElement) => { const r = b.getBoundingClientRect(), o = root.getBoundingClientRect(); return { x: r.left - o.left + r.width / 2, y: r.top - o.top + r.height / 2, w: r.width, h: r.height, k }; };
  const topButton = (col: number) => pile[0]?.buttons.find(b => b.col === col);
  const isOdd = (k: Card) => hunt?.targets.find(t => t.col === k.col && t.finding.lang === k.lang) ?? null;
  const targetsAt = (col: number) => hunt?.targets.filter(t => t.col === col) ?? [];
  const open = () => hunt?.targets.filter(t => !found.has(t.finding.id)) ?? [];

  // ---- sound. Every language is a voice: same number, same note.
  function noteAt(lang: Lang, col: number): Note | null {
    const cell = hunt!.sheets.find(s => s.lang === lang)?.cells[col]; if (!cell) return null;
    const t = hunt!.targets.find(x => x.col === col && x.finding.lang === lang), slot = hunt!.result.slots.find(s => s.id === hunt!.cols[col]), usual = mostOf(hunt!, col);
    return noteOf(col, slot?.kind ?? 'value', t ? t.finding.printed : usual, usual);
  }
  const voices = (col: number, skipOdd = false) => hunt!.sheets.filter(s => !skipOdd || !hunt!.targets.some(t => t.col === col && t.finding.lang === s.lang)).map(s => noteAt(s.lang, col));
  let heard = { col: -1, at: 0 }, places: { col: number; x: number; y: number }[] = [];
  const mapNumbers = () => { const k = pile[0]; places = k && mode !== 'fan' ? k.buttons.map(b => { const s = spotOf(k, b.el); return { col: b.col, x: s.x, y: s.y }; }) : []; };
  /** The light passes over a number: its note, louder the faster it goes. The same place waits a moment before it can sound again. */
  function hear(v: number) {
    if (v < 40 || mode !== 'pile' || story) return;
    const p = places.find(q => Math.hypot(q.x - beam.x.x, q.y - beam.y.x) < (tall ? 46 : 70)), now = performance.now();
    if (!p || (p.col === heard.col && now - heard.at < 350)) return;
    heard = { col: p.col, at: now }; chord(voices(p.col), { gap: .03, gain: Math.min(.12, .05 + v / 9000) }); pulse(topButton(p.col)?.el);
  }
  function pulse(e: HTMLElement | undefined) { if (!e || calm.matches) return; e.classList.remove('is-heard'); void e.offsetWidth; e.classList.add('is-heard'); }

  // ---- words
  const say = (text: string) => { said.textContent = ''; later(() => { said.textContent = text; }, 40); };
  const head = (...parts: Child[]) => h('h1', { class: c('head'), tabindex: '-1' }, ...parts);
  const para = (cls: string, ...parts: Child[]) => h('p', { class: c(cls) }, ...parts);
  const act = (label: string, f: () => void, kind = '') => { const b = h('button', { type: 'button', class: `${c('act')} ${kind}`.trim() }, label); b.addEventListener('click', f, on); return b; };
  const noise = soundButton(); noise.classList.add(c('act'));
  const showMe = act('Show me', () => help()), whole = act('Light the whole table', () => lightAll(!allLit)), seeAll = act('All medicines', () => opts.onSeeAll?.()), back = act('Back to the pile', () => toPile(true));
  seeAll.hidden = !opts.onSeeAll; whole.setAttribute('aria-pressed', String(allLit));
  const fill = (...parts: Child[]) => words.replaceChildren(...parts.filter((p): p is Node => !!p && typeof p !== 'string'));
  const actions = (...parts: Child[]) => foot.replaceChildren(...parts.filter((p): p is Node => !!p && typeof p !== 'string'));
  function lightAll(yes: boolean) { allLit = yes; whole.setAttribute('aria-pressed', String(yes)); whole.textContent = yes ? 'Back to the lamp' : 'Light the whole table'; shine({ all: yes ? 1 : 0 }, 500); say(yes ? 'Every sheet is lit.' : 'The lamp is back.'); }
  const onward = () => opts.onSeeAll && act(opts.others ? `See the other ${opts.others} medicines` : 'See every medicine', () => opts.onSeeAll?.(), 'is-main');
  const check = () => opts.onLive && hunt && act('Check it live', () => opts.onLive?.(hunt!.case.id));

  function pileWords() {
    root.dataset.state = 'hunt'; const again = hunt!.targets.length - open().length;
    fill(head(again ? 'There is one more. Find it.' : 'Something here differs. Find it.'),
      para('line', `${openingLine(medicine, hunt!)} They should all say the same.`), para('line', h('b', {}, 'Drag the lamp'), ' over the pile. Press a number to compare the languages.'));
    actions(noise, showMe, whole, seeAll, check());
  }
  function fanWords() {
    root.dataset.state = 'fan'; const marks = marksDiffer(hunt!, fanCol);
    fill(head('One of these differs. Press it.'), para('line', `The same place on the page, in all ${countWord(fan.length)} languages.`), marks && para('line', `A comma and a point mean the same here: ${marks[0]} is ${marks[1]}.`));
    actions(back, showMe, noise, whole);
  }

  // ---- pressing a number
  function hush() { slip.classList.remove('is-on'); pile.concat(fan).forEach(k => k.buttons.forEach(b => b.el.classList.remove('is-same'))); }
  function note(text: string, p: { x: number; y: number; h: number }) {
    slip.textContent = text; say(text); const half = tall ? 118 : 150;
    slip.style.left = px(Math.min(W - half - 8, Math.max(half + 8, p.x))); slip.style.top = px(Math.max(64, p.y - p.h * .42)); slip.classList.add('is-on'); later(() => slip.classList.remove('is-on'), 2800);
  }
  /** Every sheet that prints the same answers, one after another. */
  function agree(col: number, p: { x: number; y: number; h: number }) {
    chord(voices(col, true), { gap: .06 }); note('That one matches the others', p);
    const cards = (mode === 'fan' ? fan : pile).filter(k => !hunt!.targets.some(t => t.col === col && t.finding.lang === k.lang));
    cards.forEach((k, i) => { k.buttons.filter(b => b.col === col).forEach(b => later(() => b.el.classList.add('is-same'), calm.matches ? 0 : 60 * i));
      if (!calm.matches && k.move.now.alpha > .5) { const y = k.move.now.y; go(k, { lift: .55 }, 160, OUT, 60 * i); later(() => go(k, { lift: 0 }, 260), 60 * i + 170); if (k.paper) { const x = k.move.now.x; void y; go(k, { x: x - W * .012 }, 160, OUT, 60 * i); later(() => { if (mode === 'pile') go(k, { x: pilePose().x! }, 320); }, 60 * i + 180); } } });
  }
  function press(k: Card, b: { el: HTMLElement; col: number }) {
    touched = true; hush(); const p = spotOf(k, b.el);
    if (mode === 'pile') { send(p.x, p.y); if (targetsAt(b.col).length) toFan(b.col); else agree(b.col, p); return; }
    if (mode !== 'fan') return;
    const t = isOdd(k); send(p.x, p.y); if (t) reveal(t, k); else agree(b.col, p);
  }

  // ---- pile to fan and back
  function toFan(col: number) {
    const byKey = document.activeElement?.matches(':focus-visible');
    const from = topButton(col)!, start = spotOf(pile[0]!, from.el), f0 = parseFloat(getComputedStyle(from.el).fontSize), swift = document.activeElement === from.el || helped;
    mode = 'fan'; hush(); makeFan(col); fanWords(); size(); layFan(); hand();
    pile.forEach(k => { k.el.inert = true; go(k, { ink: 0 }, 150); go(k, { alpha: 0, r: pilePose().r! - 1.5 }, 260, OUT, 60); });
    fan.forEach((k, i) => {
      const r0 = pilePose().r!, s = f0 / k.f; go(k, { x: start.x + (k.numW * .0), y: start.y, r: r0, s, alpha: 0, ink: 1, glow: 0, lift: .7, through: 1 });
      go(k, { alpha: 1 }, 160); go(k, { x: spots[i]!.x, y: spots[i]!.y, r: spots[i]!.r, s: 1 }, 620, DRAWER, 70 + i * 45); go(k, { lift: 0 }, 420, OUT, 420 + i * 45);
    });
    const safe = spots.findIndex((_, i) => !isOdd(fan[i]!)); later(() => { if (mode === 'fan' && !story) send(spots[Math.max(0, safe)]!.x, spots[Math.max(0, safe)]!.y); }, calm.matches ? 0 : 200);
    if (swift && !helped && byKey) later(() => { if(mode==='fan')fan[0]?.buttons[0]?.el.focus({preventScroll:true}) },calm.matches ? 60 : 250);
    say(`The pile fans out. One of these differs. ${capital(countWord(fan.length))} languages.`);
  }
  function toPile(focus = false) {
    const col = fanCol; mode = 'pile'; target = null; hush(); hideCall(); pileWords(); size(); layPile(); mapSoon(); hand();
    const to = topButton(col), p = pilePose(); quick = true; pile.forEach(k => go(k, { ...p, ink: 0, glow: 0, lift: 0, through: 0 })); quick = false;
    fan.forEach((k, i) => { k.el.inert = true; go(k, { x: p.x!, y: p.y!, r: p.r!, s: .9 }, 420, MOVE, i * 25); go(k, { alpha: 0 }, 260, OUT, 160 + i * 25); });
    pile.forEach(k => { k.shown = true; k.el.inert = false; go(k, { alpha: 1 }, 300, OUT, 180); go(k, { ink: 1 }, 220, OUT, 300); });
    shine({ dim: 0, power: 1, lamp: 1 }, 250); rest(); paint();
    if (focus) later(()=>to?.el.focus({ preventScroll: true }),350);
  }

  // ---- the find
  const orange = (f: Finding) => h('span', { class: `${c('wrong')} num` }, ...printed(f.printed));
  function hideCall() { gap.classList.remove('is-on'); call.classList.remove('is-on'); }
  /** How far the odd number slides so that its digits lie on the same digits, and which sign is left over. */
  function match(ref: Card, odd: Card) {
    let dx = 0, hits = -1; const near = ref.f * .05;
    for (const a of ref.glyphs) for (const b of odd.glyphs) {
      if (a.ch !== b.ch || !/\d|\p{L}/u.test(a.ch)) continue; const d = a.x - b.x, n = odd.glyphs.filter(o => ref.glyphs.some(r => r.ch === o.ch && Math.abs(r.x - o.x - d) < near)).length;
      if (n > hits || n === hits && Math.abs(d) < Math.abs(dx)) { hits = n; dx = d; }
    }
    const mark = /[.,]/, over = ref.glyphs.filter(r => !mark.test(r.ch) && !odd.glyphs.some(o => o.ch === r.ch && Math.abs(r.x - o.x - dx) < near)), extra = odd.glyphs.filter(o => !mark.test(o.ch) && !ref.glyphs.some(r => r.ch === o.ch && Math.abs(r.x - o.x - dx) < near)).map(o => ({ ...o, x: o.x + dx }));
    return { dx, left: over.length ? over : extra };
  }
  function foundPlaces(odd: Card, ref: Card) {
    const wide = Math.max(odd.numW, ref.numW), s = tall ? Math.min(R.h * .36 / (odd.f * .76), W * .8 / wide) : Math.min(H * .238 / (odd.f * .76), W * .37 / wide), off = (k: Card) => (k.cx - k.glyphs[0]!.x - k.numW / 2) * s;
    return tall ? { s, odd: { x: W * .53 + off(odd), y: R.y + R.h * .26, r: 3 }, ref: { x: W * .5 + off(ref), y: R.y + R.h * .72, r: 2.4 }, rest: { x: W * .42, y: R.y + R.h * .5 }, over: { x: W * .5, y: R.y + R.h * .5 } }
      : { s, odd: { x: W * .775 + off(odd), y: H * .275, r: 4.4 }, ref: { x: W * .745 + off(ref), y: H * .705, r: 4 }, rest: { x: W * .7, y: H * .5 }, over: { x: W * .705, y: H * .46 } };
  }
  function reveal(t: Target, odd: Card) {
    const f = t.finding, first = !found.has(f.id), ref = fan.find(k => k !== odd && printedOn(k) === f.majority) ?? fan.find(k => !isOdd(k))!, others = fan.filter(k => !isOdd(k)), sum = sumOf(hunt!, t);
    target = t; hush(); hideCall(); found.add(f.id); if (first) opts.onFound?.(f);
    say(spoken(t, sum)); fan.forEach(k => { k.el.inert = true; });
    const oddNote = noteAt(f.lang, t.col), rest = others.map(k => noteAt(k.lang, t.col)).filter((n): n is Note => !!n), short = !first;
    odd.el.classList.add('is-odd'); if (oddNote) playFind(oddNote, rest, short);
    const m = match(ref, odd), place = () => foundPlaces(odd, ref); let q = place();
    root.dataset.state = 'scene';
    const lay = () => { q = place(); };
    const over = (k: Card, shift = 0) => { const s = q.s * (tall ? .92 : 1), left = q.over.x - ref.numW * s / 2; return { x: left + (k.cx - k.glyphs[0]!.x + shift) * s, y: q.over.y, r: 0, s }; };
    const point = f.kind === 'self-reference';
    tell(calm.matches ? [
      [0, () => { go(odd, { glow: 1 }, 200); shine({ dim: 0 }, 0); const p = odd.move.now; send(p.x, p.y, true); }],
      [300, () => others.forEach(k => go(k, { lift: .3 }, 200))],
      [600, () => { settle(t, sum); size(); lay(); finish(odd, ref, q, 0); }],
      ...climb(sum, 700, 120),
    ] : [
      // 1. The rest goes dark. The odd number stands alone and turns to light.
      [0, () => { shine({ dim: 1 }, 200); words.classList.add('is-dim'); foot.classList.add('is-dim'); const p = odd.move.now; send(p.x, p.y); go(odd, { lift: 1, s: p.s * 1.04 }, 240); fan.forEach(k => go(k, { ink: 0 }, 260)); }],
      [120, () => go(odd, { glow: 1 }, 180)],
      // 2. The others answer, one after another.
      [620, () => others.forEach((k, i) => { const s = k.move.now.s; go(k, { s: s * 1.07, lift: .5 }, 120, OUT, i * 70); later(() => { if (story) go(k, { s, lift: 0 }, 160); }, i * 70 + 130); })],
      // 3. They slide onto each other. Same number, one print.
      [1080, () => { shine({ dim: .55 }, 400); others.forEach((k, i) => go(k, over(k), 620, MOVE, i * 35)); go(odd, { ...over(odd, 0), y: q.over.y - odd.f * q.s * .98 }, 620, MOVE); send(q.over.x, q.over.y - odd.f * q.s * .5); }],
      // 4. The odd one comes down until its digits lie on the same digits. What is left over is the mistake.
      [1860, () => { if (!point) go(odd, over(odd, m.dx), 520, MOVE); send(q.over.x - ref.numW * q.s * .3, q.over.y); }],
      [2400, () => showCall(ref, over(ref), point ? [] : m.left, slipOf(medicine, f))],
      // 5. The found picture: the odd number above, the number it should match below. Words, then the sum.
      [3300, () => { hideCall(); settle(t, sum); size(); lay(); shine({ dim: 0 }, 420); finish(odd, ref, q, 640); }],
      ...climb(sum, 3750, 210),
    ]);
  }
  const printedOn = (k: Card) => k.buttons[0]!.el.textContent ?? '';
  function showCall(ref: Card, p: { x: number; y: number; s: number }, left: Glyph[], text: string) {
    const x0 = p.x - ref.cx * p.s, base = p.y + ref.f * .376 * p.s;
    if (left.length) { const a = Math.min(...left.map(g => g.x)), b = Math.max(...left.map(g => g.x + g.w)); Object.assign(gap.style, { left: px(x0 + a * p.s), width: px((b - a) * p.s), top: px(base + ref.f * .1 * p.s) }); gap.classList.add('is-on'); }
    call.textContent = `${text}.`; call.style.left = px(tall ? W / 2 : p.x + (ref.numW / 2 - ref.cx + ref.glyphs[0]!.x) * p.s); call.style.top = px(base + ref.f * .3 * p.s); call.classList.add('is-on');
  }
  function finish(odd: Card, ref: Card, q: ReturnType<typeof foundPlaces>, ms: number) {
    let n = 0; for (const k of fan) if (k !== odd && k !== ref) { n++; go(k, { x: q.rest.x - n * W * .012, y: q.rest.y + n * 4, r: -2.5 - n * 3.6, s: q.s, ink: 0, lift: 0, through: 0, alpha: 0 }, ms, MOVE); k.el.classList.add('is-behind'); }
    go(odd, { ...q.odd, s: q.s, lift: .25, ink: 0, glow: 1, alpha: 1 }, ms, MOVE); go(ref, { ...q.ref, s: q.s, lift: .15, ink: 0, alpha: 1 }, ms, MOVE);
    send(q.odd.x + odd.numW * q.s * .36, q.odd.y - odd.f * q.s * .16);
  }

  // ---- found: the words beside the picture
  let bars: { ref: HTMLElement; odd: HTMLElement; refT: HTMLElement; oddT: HTMLElement; rows: HTMLElement[]; foot: HTMLElement; proof: HTMLElement } | null = null;
  const round = (n: number) => String(Number(n.toFixed(4)));
  function sumTable(sum: Sum) {
    const rows = sum.rows.map(r => h('tr', {}, h('th', { scope: 'row' }, r.label), h('td', { class: 'num' }, ...printed(r.ref)), h('td', { class: `num${r.wrong ? ' is-odd' : ''}` }, ...printed(r.odd)), h('td', { class: c('sign') }, r.wrong && 'differs')));
    const refT = h('td', { class: 'num' }, '0'), oddT = h('td', { class: 'num is-odd' }, '0'), ref = h('i'), odd = h('i'), short = round(sum.refTotal - sum.oddTotal);
    const foot = h('tr', {}, h('th', { scope: 'row' }, 'Adds up to'), refT, oddT, h('td', { class: c('sign') }, sum.refTotal > sum.oddTotal ? `${short} short` : 'differs'));
    const table = h('table', { class: c('sum') }, h('thead', {}, h('tr', {}, h('td'), h('th', { scope: 'col' }, LANG[sum.ref]), h('th', { scope: 'col' }, LANG[sum.odd]), h('td'))), h('tbody', {}, ...rows),
      h('tfoot', {}, foot, h('tr', { class: c('bars'), 'aria-hidden': 'true' }, h('td'), h('td', {}, ref), h('td', { class: 'is-short' }, odd), h('td'))));
    return { table, rows, refT, oddT, ref, odd, foot };
  }
  /** Each row adds to the totals, which stop short. All sums come from the printed numbers. */
  function climb(sum: Sum | null, from: number, gapMs: number): [number, () => void][] {
    if (!sum) return [[from + 400, () => bars?.proof.classList.add('is-in')]];
    const add = (side: 'ref' | 'odd', n: number) => sum.rows.slice(0, n).reduce((s, r) => s + Number(r[side].replace(',', '.')), 0), out: [number, () => void][] = [];
    sum.rows.forEach((_, i) => out.push([from + i * gapMs, () => { if (!bars) return; bars.rows[i]!.classList.add('is-in'); bars.foot.classList.add('is-in'); const a = i + 1 === sum.rows.length; bars.refT.textContent = a ? String(sum.refTotal) : round(add('ref', i + 1)); bars.oddT.textContent = a ? String(sum.oddTotal) : round(add('odd', i + 1));
      bars.ref.style.transform = `scaleX(${Math.min(1, add('ref', i + 1) / 100)})`; bars.odd.style.transform = `scaleX(${Math.min(1, add('odd', i + 1) / 100)})`; if (!quick) playRow(i); }]));
    const end = from + sum.rows.length * gapMs; out.push([end + 90, () => { bars?.foot.classList.add('is-full'); if (!quick) playTotals(sum.refTotal, sum.oddTotal); }], [end + 420, () => bars?.proof.classList.add('is-in')]);
    return out;
  }
  function settle(t: Target, sum: Sum | null) {
    const f = t.finding, why = because(hunt!, t), left = open(), all = hunt!.targets.length, more = hunts.filter(x => x !== hunt && !solved(x) && x.targets.length);
    mode = 'found'; root.dataset.state = left.length ? 'found' : 'done'; words.classList.remove('is-dim'); foot.classList.remove('is-dim');
    const s = sum ? sumTable(sum) : null, votes = !sum && h('table', { class: `${c('sum')} is-votes` }, h('tbody', {}, ...votesOf(hunt!, t).map(v => h('tr', { class: 'is-in' }, h('th', { scope: 'row' }, LANG[v.lang]), h('td', { class: `num${v.wrong ? ' is-odd' : ''}` }, ...(v.printed ? printed(v.printed) : ['not in this passage'])), h('td', { class: c('sign') }, v.wrong && 'differs')))));
    if (document.activeElement === document.body || helped) later(()=>words.querySelector('h1')?.focus({preventScroll:true}),0);
    const from = () => { const k = fan.find(x => isOdd(x) === t || x.lang === f.lang); return k?.buttons[0]?.el.getBoundingClientRect(); };
    const show = () => openOfficial({ medicine, finding: f, from: from() });
    const strip = proofStrip({ medicine, finding: f, from: from() });
    const proof = h('div', { class: c('proof') }, strip);
    if (strip) proof.addEventListener('click', e => { if (!e.defaultPrevented && !(e.target as Element).closest('button, a')) show(); }, on);
    bars = { ref: s?.ref ?? h('i'), odd: s?.odd ?? h('i'), refT: s?.refT ?? h('i'), oddT: s?.oddT ?? h('i'), rows: s?.rows ?? [], foot: s?.foot ?? h('i'), proof };
    const slipLine = `${slipOf(medicine, f)}.`, next = left.length ? act(left.length === 1 ? 'There is one more in this sentence' : `There are ${countWord(left.length)} more in this sentence`, () => { helped = false; toPile(true); }, 'is-next')
      : more.length ? act('There is one more in another sentence', () => { nth = hunts.indexOf(more[0]!); hunt = hunts[nth]; helped = false; mode = 'pile'; makePile(); begin(); words.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true }); scrollTo(0, 0); }, 'is-next') : null;
    fill(head(`${LANG[f.lang]} says `, orange(f)), para('slipline', slipLine), para('line', saysExactly(medicine, f), why && ` ${why}`), s?.table ?? votes, !left.length && all > 1 && para('done', helped ? 'That is both.' : `You found ${all === 2 ? 'both' : `all ${countWord(all)}`}.`));
    const small = para('small', standing(f), ' ', SAFETY, ' ', `${medicine.name}, section ${hunt!.case.section}. ${SOURCE}`);
    const seen = act('See it on the official page', show, strip ? '' : 'is-main is-plain');
    const reviewed = hunts.flatMap((h,i)=>h.targets.filter(x=>found.has(x.finding.id)).map(x=>({x,i})));
    const other = reviewed[(reviewed.findIndex(z=>z.x===t)+1)%reviewed.length];
    const revisit = other && reviewed.length>1 && !next && act('Review '+LANG[other.x.finding.lang],()=>{
      skip();nth=other.i;hunt=hunts[nth];makePile();openFound(other.x);
      words.querySelector('h1')?.focus({preventScroll:true});scrollTo(0,0);
    });
    actions(proof, small, h('div', { class: c('acts') }, onward(), seen, next, revisit, check(), noise));
  }
  function spoken(t: Target, sum: Sum | null) {
    const f = t.finding, why = because(hunt!, t), left = hunt!.targets.filter(x => x !== t && !found.has(x.finding.id)).length;
    return `${helped ? 'Here it is.' : 'You found it.'} ${LANG[f.lang]} says ${f.printed}. ${slipOf(medicine, f)}. ${saysExactly(medicine, f)}${sum ? ` ${LANG[sum.ref]} adds up to ${sum.refTotal}, ${LANG[sum.odd]} to ${sum.oddTotal}.` : ''}${why ? ` ${why}` : ''}${left ? ' There is one more in this sentence.' : ''} ${standing(f)}`.replace(/\s+/g, ' ');
  }
  /** Straight to the found picture, for a visitor who comes back to a sentence they have solved. */
  function openFound(t: Target) {
    makeFan(t.col); target = t; const sum = sumOf(hunt!, t); quick = true; mode = 'found'; settle(t, sum); size(); layFan();
    const odd = fan.find(k => isOdd(k) === t)!, ref = fan.find(k => k !== odd && printedOn(k) === t.finding.majority) ?? fan.find(k => !isOdd(k))!;
    pile.forEach(k => { k.el.inert = true; go(k, { alpha: 0 }); }); fan.forEach(k => { k.el.inert = true; go(k, { ...pose(), through: 1 }); }); odd.el.classList.add('is-odd');
    size(); finish(odd, ref, foundPlaces(odd, ref), 0); climb(sum, 0, 0).forEach(s => s[1]()); quick = false; beam.x.set(aim.x.to); beam.y.set(aim.y.to); aim.x.set(aim.x.to); aim.y.set(aim.y.to); hand(); paint();
  }

  /** "Show me": the same steps the visitor would take, one by one. */
  function help() {
    touched = true; helped = true; const t = mode === 'fan' ? targetsAt(fanCol).find(x => !found.has(x.finding.id)) ?? targetsAt(fanCol)[0] : open()[0] ?? hunt?.targets[0]; if (!t) return;
    const inFan = () => { const k = fan.find(x => isOdd(x) === t); if (!k || mode !== 'fan') return; const p = k.move.now; send(p.x, p.y); later(() => { if (mode === 'fan' && !story) reveal(t, k); }, calm.matches ? 0 : 300); };
    if (mode === 'fan') { inFan(); return; }
    const b = topButton(t.col); if (!b || mode !== 'pile') return; const p = spotOf(pile[0]!, b.el); send(p.x, p.y);
    later(() => { if (mode !== 'pile') return; toFan(t.col); later(inFan, calm.matches ? 0 : 890); }, calm.matches ? 0 : 460);
  }

  // ---- the hand on the lamp
  let grip: { id: number; px: number; py: number; ox: number; oy: number; moved: boolean; t: number } | null = null, swallow = false;
  const local = (e: PointerEvent | MouseEvent) => { const r = root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function down(e: PointerEvent) {
    if (e.button || grip || !e.isPrimary) return;
    if (story && mode === 'found') skip(); else if (story) { skip(); swallow = true; later(() => { swallow = false; }, 400); return; }
    swallow = false; const p = local(e), onLamp = lamp.contains(e.target as Node);
    // Held by the lamp, the light keeps its distance. A thumb on the paper gets the light above it, so it never hides the number.
    const o = onLamp ? { x: aim.x.x - p.x, y: aim.y.x - p.y } : e.pointerType === 'mouse' ? { x: 0, y: 0 } : { x: -34, y: -86 };
    grip = { id: e.pointerId, px: e.clientX, py: e.clientY, ox: o.x, oy: o.y, moved: false, t: performance.now() }; root.classList.add('is-pressed'); if (onLamp) e.preventDefault();
  }
  function move(e: PointerEvent) {
    if (!grip || e.pointerId !== grip.id) return;
    if (!grip.moved) { if (Math.hypot(e.clientX - grip.px, e.clientY - grip.py) < 7) return; grip.moved = held = touched = true; root.classList.add('is-held'); hush(); shine({ power: .88 }, 140); (e.currentTarget as Element).setPointerCapture(e.pointerId); }
    const p = local(e), now = performance.now(), dt = Math.max(8, now - grip.t), x = aim.x.x, y = aim.y.x; send(p.x + grip.ox, p.y + grip.oy, true); grip.t = now;
    speed = { x: speed.x * .6 + (aim.x.x - x) / dt * 1000 * .4, y: speed.y * .6 + (aim.y.x - y) / dt * 1000 * .4, at: now };
  }
  function up(e: PointerEvent) {
    if (!grip || e.pointerId !== grip.id) return;
    swallow = grip.moved; const glide = grip.moved && !calm.matches && performance.now() - speed.at < 60; grip = null; held = false; root.classList.remove('is-held', 'is-pressed');
    if (glide) { const v = Math.hypot(speed.x, speed.y), d = Math.min(120, v * .09); if (d > 4) send(aim.x.x + speed.x / v * d, aim.y.x + speed.y / v * d); }
    speed = { x: 0, y: 0, at: 0 }; shine({ power: 1 }, 220); if (swallow) later(() => { swallow = false; }, 60);
  }
  for (const t of [stage, lamp]) { t.addEventListener('pointerdown', down, on); t.addEventListener('pointermove', move, on); t.addEventListener('pointerup', up, on); t.addEventListener('pointercancel', up, on); }
  root.addEventListener('dragstart', e => e.preventDefault(), on);
  // While the find plays, any press or key goes to its end.
  panel.addEventListener('pointerdown', () => { if (story && mode === 'found') skip(); else if (story) { skip(); swallow = true; later(() => { swallow = false; }, 400); } }, { ...on, capture: true });
  root.addEventListener('click', e => {
    if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); return; }
    if (panel.contains(e.target as Node)) return;
    const hit = (e.target as Element).closest('button');
    for (const k of mode === 'fan' ? fan : pile) for (const b of k.buttons) if (b.el === hit) { press(k, b); return; }
    if (stage.contains(e.target as Node) && mode !== 'found') { touched = true; hush(); const p = local(e); send(p.x, p.y); }
  }, { ...on, capture: true });
  root.addEventListener('focusin', e => {
    const cards = mode === 'fan' ? fan : pile;
    for (const k of cards) for (const b of k.buttons) if (b.el === e.target && b.el.matches(':focus-visible')) { touched = true; hush(); const p = spotOf(k, b.el); send(p.x, p.y); if (k.col >= 0) { p.x = k.move.now.x; } }
  }, on);
  root.addEventListener('keydown', e => {
    if (story && mode !== 'found' && !['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) { skip(); e.preventDefault(); return; }
    if (e.key === 'Escape' && mode === 'fan') { toPile(true); return; }
    const d = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[e.key]; if (!d) return;
    const all = (mode === 'fan' ? fan : pile.slice(0, 1)).flatMap(k => k.buttons.map(b => spotOf2(k, b))), me = all.find(b => b.el === document.activeElement); if (!me) return;
    e.preventDefault(); // the nearest number in that direction
    const next = all.filter(b => b !== me && (b.x - me.x) * d[0] + (b.y - me.y) * d[1] > 8).sort((a, b) => far(a) - far(b))[0]; next?.el.focus();
    function far(b: { x: number; y: number }) { const x = b.x - me!.x, y = b.y - me!.y; return Math.abs(d![0] ? x : y) + 2.2 * Math.abs(d![0] ? y : x); }
  }, on);
  const spotOf2 = (k: Card, b: { el: HTMLElement; col: number }) => ({ ...spotOf(k, b.el), el: b.el });

  // ---- begin
  const mapSoon = () => later(mapNumbers, 700);
  /** The lamp starts where all languages agree, so nothing is given away. */
  function rest(jump = false) {
    const k = pile[0]; if (!k) return; const cols = k.buttons.filter(b => !targetsAt(b.col).length), b = cols[0] ?? k.buttons.at(-1); if (!b) return;
    const m = matrixOf(k), l = b.el.offsetParent as HTMLElement, x = parseFloat(getComputedStyle(root).getPropertyValue(`--x${b.col}`)), y = parseFloat(getComputedStyle(root).getPropertyValue(`--y${b.col}`)), f = parseFloat(getComputedStyle(root).getPropertyValue(`--f${b.col}`)); void l;
    const p = at(m, x + b.el.offsetWidth / 2, y + f * .5); send(p.x, p.y, jump); if (jump) { beam.x.set(p.x); beam.y.set(p.y); }
  }
  function place() { // everything where it belongs, at once
    size();
    if (mode === 'found' && target) { layFan(); const odd = fan.find(k => isOdd(k) === target)!, ref = fan.find(k => k !== odd && printedOn(k) === target!.finding.majority) ?? fan.find(k => !isOdd(k))!; quick = true; finish(odd, ref, foundPlaces(odd, ref), 0); quick = false; }
    else if (mode === 'fan') { layFan(); quick = true; fan.forEach((k, i) => go(k, { x: spots[i]!.x, y: spots[i]!.y, r: spots[i]!.r, s: 1 })); quick = false; }
    else { layPile(); quick = true; pile.forEach(k => go(k, { ...pilePose(), alpha: 1, ink: 1 })); quick = false; }
    light?.resize(); hand();
  }
  function begin() {
    if (hunt && hunting && solved(hunt)) { openFound(hunt.targets.find(t => t.finding.lang !== 'en') ?? hunt.targets[0]!); return; }
    if (hunting) pileWords(); else quiet();
    place(); rest(true); paint(); mapSoon();
  }
  function quiet() {
    seeAll.hidden = true; const lost = medicine.findings[0], another = hunts.length > 1 && act('Another piece of text', () => { nth = (nth + 1) % hunts.length; hunt = hunts[nth]; makePile(); begin(); });
    if (lost) { // A mismatch we cannot point to on the sheets is still a mismatch. Never show the clean message.
      mode = 'lost'; root.dataset.state = 'clear';
      fill(head(`${LANG[lost.lang]} says `, orange(lost)), ...medicine.findings.map(f => para('line', `${slipOf(medicine, f)}. ${saysExactly(medicine, f)}`)), para('small', standing(lost), ' ', SAFETY, ' ', SOURCE));
      actions(h('div', { class: c('acts') }, onward(), check(), noise)); return;
    }
    mode = 'clear'; root.dataset.state = 'clear';
    fill(head(`No mismatch confirmed for ${medicine.name}`), para('line', `${medicine.name}. ${checkedLine(medicine)}`), para('small', `Checked on ${dateWords(medicine.checkedAt)}. We did not check the rest of the document. ${SAFETY} ${SOURCE}`));
    actions(h('div', { class: c('acts') }, onward(), another, check(), whole, noise));
  }
  makePile(); begin();
  if (!hunt) stage.hidden = top.hidden = true;
  let seen = { w: root.clientWidth, h: innerHeight };
  const watch = new ResizeObserver(() => { const now = { w: root.clientWidth, h: innerHeight }; if (now.w === seen.w && now.h === seen.h) return; seen = now; if (story) skip(); place(); if (mode === 'pile' || mode === 'clear') rest(true); mapSoon(); paint(); });
  watch.observe(root); addEventListener('resize', () => { if (innerHeight !== seen.h && !tall) { seen.h = innerHeight; if (story) skip(); place(); if (mode === 'pile' || mode === 'clear') rest(true); mapSoon(); paint(); } }, on);
  void document.fonts?.ready.then(() => { if (stop.signal.aborted || story || mode === 'fan') return; place(); if (!touched && (mode === 'pile' || mode === 'clear')) rest(true); paint(); mapNumbers();
    // Let the interactive paper paint before allocating the WebGL surface.
    requestAnimationFrame(()=>requestAnimationFrame(()=>{if(!stop.signal.aborted && !story)void lightUp()})); });
  // One slow pass shows what the lamp does, between two places where the languages agree. The first touch ends it.
  if (hunt && !calm.matches ) later(() => {
    if (touched || held || (mode !== 'pile' && mode !== 'clear')) return; const same = pile[0]!.buttons.filter(b => !targetsAt(b.col).length), b = same[1] ?? same[0]; if (!b) return;
    aim.x.k = aim.y.k = 9; aim.x.d = aim.y.d = 6; const p = spotOf(pile[0]!, b.el); send(p.x, p.y); later(() => { aim.x.k = aim.y.k = 170; aim.x.d = aim.y.d = 22; }, 2600);
  }, 1300);

  return { destroy() { stop.abort(); watch.disconnect(); cancelAnimationFrame(frame); timers.forEach(clearTimeout); light?.destroy(); light = null; root.remove(); } };
}

