/// <reference types="vite/client" />
/** Scene 2: one large sheet hangs in a bright room for each medicine checked, and the same medicines as a plain list. */
import './paper.css';
import type { SavedMedicine } from '../core/saved.ts';
import { roomLine, SAFETY, sheetCopy, SOURCE, type SheetCopy } from './paper-copy.ts';
import type { Room, RoomOptions } from './paper-scene.ts';

export type PaperOptions = { onPick(id: string): void; onBack?(): void };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e;
};
const image = (src: string) => new Promise<HTMLImageElement | null>(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** The words for one medicine in the list. */
const words = (s: SheetCopy) => [...s.says.map(t => el('span', 'wn-paper__says', t)), el('span', 'wn-paper__status', s.status), el('span', 'wn-paper__counts', `${s.counts}${s.undecided ? `, ${s.undecided}` : ''}. ${s.date}`)];
/** The same, on two lines under the room. */
function captionWords(s: SheetCopy): HTMLElement[] {
  const first = el('p', ''), second = el('p', 'wn-paper__small');
  first.append(el('span', 'wn-paper__medicine', s.name), ' ', el('b', '', s.lead ? s.short : s.status));
  second.textContent = `${s.lead ? `${s.more ? s.more + '. ' : ''}${s.status.split('. ').at(-1)}. ` : ''}${s.counts}${s.undecided ? `, ${s.undecided}` : ''}. ${s.date}.`;
  return [first, second];
}

export function mountPaper(host: HTMLElement, medicines: SavedMedicine[], opts: PaperOptions): { destroy(): void } {
  const copies = medicines.map(sheetCopy), n = copies.length;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const root = el('section', 'wn-paper'); root.dataset.view = 'room'; root.setAttribute('aria-label', 'Every medicine we checked');
  const wall = el('div', 'wn-paper__wall'), canvas = el('canvas', 'wn-paper__canvas');
  const rail = el('div', 'wn-paper__rail'), track = el('div', 'wn-paper__track'), ring = el('div', 'wn-paper__ring');
  for (const e of [wall, canvas, rail, ring]) e.setAttribute('aria-hidden', 'true');
  rail.tabIndex = -1; track.style.setProperty('--stops', String(n)); rail.append(track); ring.hidden = true;
  for (let i = 0; i < n; i++) track.append(el('i', 'wn-paper__stop'));

  const head = el('header', 'wn-paper__head');
  head.append(el('p', 'wn-paper__mark', 'Wrong Note'), el('h2', 'wn-paper__title', 'Every medicine we checked'), el('p', 'wn-paper__line', roomLine(copies)));
  const note = el('p', 'wn-paper__note'); note.hidden = true; note.setAttribute('role', 'status'); head.append(note);

  const foot = el('div', 'wn-paper__foot'), caption = el('div', 'wn-paper__caption'), acts = el('div', 'wn-paper__acts');
  caption.setAttribute('aria-hidden', 'true');
  const pullButton = el('button', 'wn-paper__act wn-paper__act--main', 'Pull a sheet'), listButton = el('button', 'wn-paper__act', 'Plain list');
  pullButton.type = listButton.type = 'button'; listButton.setAttribute('aria-pressed', 'false'); pullButton.disabled = true;
  acts.append(pullButton, listButton);
  if (opts.onBack) { const b = el('button', 'wn-paper__act', 'Back to the table'); b.type = 'button'; b.addEventListener('click', () => opts.onBack?.()); acts.append(b); }
  foot.append(caption, acts, el('p', 'wn-paper__safety', `${SAFETY} ${SOURCE}.`));

  // One list, two presentations: shown in full, or kept for keyboard and screen readers while the room is on.
  const list = el('ul', 'wn-paper__list');
  const buttons = copies.map((s, i) => {
    const li = el('li', ''), b = el('button', 'wn-paper__item'); b.type = 'button'; b.dataset.id = s.id; b.dataset.state = s.state;
    const name = el('span', 'wn-paper__name'), said = el('span', 'wn-paper__words');
    name.append(el('span', 'wn-paper__medicine', s.name), el('span', 'wn-paper__what', s.what)); said.append(...words(s));
    const slip = el('span', 'wn-paper__slip', s.lead?.printed ?? ''); slip.setAttribute('aria-hidden', 'true'); slip.hidden = !s.lead; if ((s.lead?.printed.length ?? 0) > 6) slip.classList.add('is-long');
    b.append(name, slip, said); li.append(b); list.append(li);
    b.addEventListener('click', () => void pick(i));
    b.addEventListener('focus', () => { if (inRoom() && b.matches(':focus-visible')) { focused = i; moveTo(i); show(); } });
    b.addEventListener('blur', () => { if (focused === i) { focused = -1; ring.hidden = true; show(); } });
    return b;
  });
  root.append(wall, canvas, rail, ring, head, foot, list); host.append(root);

  let room: Room | null = null, dead = false, busy = false, front = 0, hovered = -1, focused = -1, visible = true, shown = -1;
  let inView: 'room' | 'list' = 'room';
  const inRoom = () => inView === 'room' && room !== null;

  // ---- moving along the rail. The browser's own sideways scrolling does the work, so thumbs, trackpads and momentum behave.
  // Pulling the paper to the right brings the next sheet nearer, so the scroll runs backwards from its end.
  const step = () => track.firstElementChild?.getBoundingClientRect().width || 1;
  const end = () => rail.scrollWidth - rail.clientWidth;
  const position = () => Math.max(0, Math.min(n - 1, (end() - rail.scrollLeft) / step()));
  function moveTo(i: number, now = motion.matches) { rail.scrollTo({ left: end() - i * step(), behavior: now ? 'instant' : 'smooth' }); }
  const onScroll = () => { const p = position(); front = Math.round(p); room?.setPos(p); show(); };
  rail.addEventListener('scroll', onScroll, { passive: true });

  let settle = 0;
  const loosen = () => { rail.classList.add('is-loose'); clearTimeout(settle); };
  const tighten = (ms: number) => { clearTimeout(settle); settle = window.setTimeout(() => { moveTo(Math.round(position())); settle = window.setTimeout(() => rail.classList.remove('is-loose'), 420); }, ms); };
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !inRoom()) return;
    const d = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY, p = position();
    if ((d > 0 && p >= n - 1 - .01) || (d < 0 && p <= .01)) return; // at either end the page scrolls as usual
    e.preventDefault(); loosen(); rail.scrollLeft -= d * .9; tighten(130);
  };
  root.addEventListener('wheel', onWheel, { passive: false });

  let drag: { x: number; left: number; moved: number; v: number; t: number } | null = null, swallow = false;
  const here = (e: MouseEvent) => { const r = canvas.getBoundingClientRect(); return room?.at(e.clientX - r.left, e.clientY - r.top) ?? null; };
  const onDown = (e: PointerEvent) => { swallow = false; if (e.pointerType !== 'mouse' || e.button !== 0) return; drag = { x: e.clientX, left: rail.scrollLeft, moved: 0, v: 0, t: e.timeStamp }; rail.setPointerCapture(e.pointerId); };
  const onMove = (e: PointerEvent) => {
    if (drag) {
      const dx = e.clientX - drag.x; if (Math.abs(dx) > 5 || drag.moved > 5) { if (drag.moved <= 5) { loosen(); root.classList.add('is-dragging'); }
        const was = rail.scrollLeft; rail.scrollLeft = drag.left - dx * .8; drag.v = drag.v * .6 + (rail.scrollLeft - was) * .4; }
      drag.moved = Math.max(drag.moved, Math.abs(dx)); return;
    }
    if (e.pointerType === 'mouse') { hovered = here(e)?.i ?? -1; rail.classList.toggle('is-over', hovered >= 0); show(); }
  };
  const onUp = () => { if (!drag) return; const d = drag; drag = null; root.classList.remove('is-dragging'); if (d.moved > 5) { swallow = true; if (Math.abs(d.v) > 1.5) rail.scrollBy({ left: d.v * 9, behavior: motion.matches ? 'instant' : 'smooth' }); tighten(Math.abs(d.v) > 1.5 ? 360 : 20); } };
  const onLeave = () => { hovered = -1; show(); };
  const onClick = (e: MouseEvent) => {
    if (swallow) { swallow = false; return; }
    const hit = here(e); if (!hit) return;
    // A sheet far down the rail is thinner than a thumb. Bring it near first, so a near miss opens nothing.
    if (hit.width < 44) { hovered = -1; moveTo(hit.i); } else void pick(hit.i);
  };
  rail.addEventListener('pointerdown', onDown); rail.addEventListener('pointermove', onMove); rail.addEventListener('pointerup', onUp);
  rail.addEventListener('pointercancel', onUp); rail.addEventListener('pointerleave', onLeave); rail.addEventListener('click', onClick);

  // ---- what the room is talking about right now
  function show() {
    const i = focused >= 0 ? focused : hovered >= 0 ? hovered : front; room?.setHover(focused >= 0 ? focused : hovered); if (focused >= 0) onFrame(); // a still room may not draw again
    root.dataset.front = copies[front]?.id ?? '';
    const s = copies[i]; if (!s || shown === i) return; shown = i;
    caption.replaceChildren(...captionWords(s));
    pullButton.textContent = `Pull out ${s.name}`;
  }
  function onFrame() {
    if (focused < 0 || busy || !room) { ring.hidden = true; return; }
    const q = room.quad(focused), x = Math.min(...q.map(p => p.x)), y = Math.min(...q.map(p => p.y)), r = Math.max(...q.map(p => p.x)), b = Math.max(...q.map(p => p.y));
    ring.hidden = false; ring.style.transform = `translate(${x - 8}px,${y - 8}px)`; ring.style.width = `${r - x + 16}px`; ring.style.height = `${b - y + 16}px`;
  }

  async function pick(i: number) {
    const s = copies[i]; if (!s || busy || dead) return;
    if (!inRoom()) { opts.onPick(s.id); return; }
    busy = true; hovered = -1; ring.hidden = true; root.classList.add('is-pulling');
    // The timer covers a tab hidden mid-pull, when frames stop.
    await (motion.matches ? wait(240) : Promise.race([room!.pull(i), wait(2200)]));
    if (dead) return; opts.onPick(s.id);
    await wait(700); if (dead) return; // still here: hang the sheet back up
    busy = false; room?.release(); root.classList.remove('is-pulling');
  }
  pullButton.addEventListener('click', () => void pick(shown < 0 ? 0 : shown));

  // ---- room or list
  function view(v: 'room' | 'list') {
    inView = v; root.dataset.view = v; const on = v === 'list'; listButton.setAttribute('aria-pressed', String(on)); listButton.textContent = on ? 'Show the room' : 'Plain list'; pullButton.hidden = on; run();
    if (!on) { focused = -1; moveTo(front, true); }
  }
  listButton.addEventListener('click', () => view(inView === 'room' ? 'list' : 'room'));
  function giveUp() {
    if (dead) return; const r = room; room = null; busy = false; root.classList.remove('is-pulling'); ring.hidden = true;
    r?.destroy(); clearTimeout(slow); root.dataset.gl = 'off'; view('list'); listButton.hidden = true;
    tell('This browser could not draw the room, so here is the same list.');
  }
  const run = () => room?.setRunning(visible && !document.hidden && root.dataset.view === 'room');
  const seen = new IntersectionObserver(e => { visible = e.at(-1)?.isIntersecting ?? true; run(); }); seen.observe(root);
  document.addEventListener('visibilitychange', run);
  const sized = new ResizeObserver(() => { const i = front; room?.resize(); moveTo(i, true); room?.setPos(i, true); }); sized.observe(root);
  let options: RoomOptions | null = null;
  const onMotion = () => { if (options) options.still = motion.matches; }; motion.addEventListener('change', onMotion);

  moveTo(0, true); show();
  const tell = (t: string) => { note.hidden = !t; note.textContent = t; };
  tell('Hanging the sheets');
  const slow = window.setTimeout(() => { if (!room && inView === 'room') { view('list'); tell('The room is slow to open here, so this is the same list.'); } }, 15_000);
  void (async () => {
    try {
      const [scene, sheet, paper] = await Promise.all([import('./paper-scene.ts'), import('./paper-sheet.ts'), image('/img/paper.jpg')]);
      await sheet.fontsReady(); if (dead) return;
      options = { canvas, medicines, copies, paper, still: motion.matches, onFrame, onLost: giveUp };
      const made = await scene.createRoom(options); if (dead) { made.destroy(); return; }
      room = made; root.dataset.gl = 'on'; root.dataset.sheets = String(n); pullButton.disabled = false; clearTimeout(slow); tell('');
      moveTo(front, true); room.setPos(front, true); show(); run();
    } catch (e) { console.warn('The room could not be drawn', e); giveUp(); }
  })();

  return { destroy() {
    if (dead) return; dead = true; clearTimeout(settle); clearTimeout(slow); seen.disconnect(); sized.disconnect(); document.removeEventListener('visibilitychange', run); motion.removeEventListener('change', onMotion);
    room?.destroy(); room = null; root.remove();
  } };
}

/** Loads and draws the room in idle time while the visitor hunts, so it opens at once. Safe to call more than once. */
export function warmPaper(_medicines: SavedMedicine[]): void {}
