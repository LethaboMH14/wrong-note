import './style.css';
import './main.css';
import type { SavedData, SavedMedicine } from './core/saved.ts';
import { found } from './ui/found.ts';
import { mountEnding } from './ending.ts';
import { reviewCoverage } from './core/comparison.ts';
import { verifyReview } from './core/reviews.ts';
import { travel } from './travel.ts';

type View = { destroy(): void };
export type Place = 'table' | 'room' | 'live';
type Screen = { place: Place; title: string; load(): Promise<() => View> };

const el = document.getElementById('view')!, said = document.getElementById('said')!, body = document.body;
const HOME = document.title;
/** The colour round the page on a phone: the dark room round the table, the pale wall of the hall. */
const RIM: Record<Place, string> = { table: '#14100c', live: '#14100c', room: '#cfccc7' };
const go = (hash: string) => { location.hash = hash; };
const plain = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** #/ is the hunt, #/medicines the hall of paper, #/m/<id> one medicine, #/check/<id>/<text> the live check.
 *  Each screen is its own download, so one that breaks cannot take the others down, and the first one stays light. */
function screenFor(hash: string, all: SavedMedicine[]): Screen {
  const [, a = '', id = '', caseId = ''] = hash.split('/').map(plain);
  const med = all.find(m => m.id === id) ?? all.find(m => m.id === 'entresto') ?? all[0]!;
  if (a === 'medicines') return { place: 'room', title: `All ${all.length} medicines`, load: () => import('./ui/hall.ts').then(p => () => p.mountPaper(el, all, { onPick: x => go(`#/m/${x}`), onBack: () => go('#/') })) };
  if (a === 'check') return { place: 'live', title: `Check ${med.name} live`, load: () => import('./ui/live.ts').then(l => () => l.mountLive(el, all, { medicine: med.id, caseId, onBack: () => go(`#/m/${location.hash.split('/')[2] || med.id}`),
    onChange: (m, c) => history.replaceState(history.state, '', `#/check/${m}/${encodeURIComponent(c)}`) })) };
  return { place: 'table', title: a === 'm' ? `${med.name} on the light table` : '', load: () => import('./ui/table.ts').then(t => () => t.mountTable(el, med, { others: all.length - 1, onFound: f => found.add(f.id), onSeeAll: () => go('#/medicines'), onLive: c => go(`#/check/${med.id}/${encodeURIComponent(c)}`) })) };
}

let view: View | null = null, at: Place | null = null, turn = 0, entry = 0;
const heights = new Map<number, number>();

async function show(all: SavedMedicine[]): Promise<void> {
  const mine = ++turn, s = screenFor(location.hash, all), first = at === null;
  // Coming back to a page of this visit: its entry already has a number, so go back to where it was.
  const back = (history.state as { n?: number } | null)?.n, from = entry, wasAt = scrollY;
  const slow = setTimeout(() => { body.dataset.wait = s.place === 'room' ? 'Opening the hall' : 'Loading'; said.textContent = body.dataset.wait; }, 450);
  let make: () => View;
  try { make = await s.load(); } catch (e) { make = () => sorry(e); }
  clearTimeout(slow); if (mine !== turn) return; delete body.dataset.wait;
  heights.set(from, wasAt); entry = back ?? Math.max(0, ...heights.keys(), from) + 1; if (back === undefined) history.replaceState({ n: entry }, '');
  await travel(at, s.place, () => {
    try { view?.destroy(); } catch (e) { console.warn(e); }
    el.replaceChildren(); at = s.place; body.dataset.view = s.place;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', RIM[s.place]);
    document.title = s.title ? `${s.title} | Wrong Note` : HOME;
    try { view = make(); } catch (e) { el.replaceChildren(); view = sorry(e); }
    scrollTo({ top: back === undefined ? 0 : heights.get(back) ?? 0, behavior: 'instant' });
    if (!first) arrive(s);
  });
}

/** Tells a screen reader where it is now: the focus goes to the new heading and the name of the screen is spoken. */
function arrive(s: Screen): void {
  const h = el.querySelector<HTMLElement>('h1');
  if (h) { if (!h.hasAttribute('tabindex')) h.tabIndex = -1; h.focus({ preventScroll: true }); }
  said.textContent = s.title || 'The light table';
}

function sorry(e: unknown): View {
  console.warn('This screen did not load', e);
  const box = document.createElement('section'); box.className = 'fail';
  box.innerHTML = '<h1 tabindex="-1">This screen did not load</h1><p>The rest of the site still works. Check your connection and try again.</p><p><button type="button">Try again</button> <a href="#/">Back to the lamp</a> <a href="#/medicines">See all the medicines</a></p>';
  box.querySelector('button')!.addEventListener('click', () => location.reload()); el.append(box);
  return { destroy: () => box.remove() };
}

/** The hall is heavy, so it loads while the visitor hunts: in idle time, never while a finger or a mouse button is down, and not when the browser asks to save data. */
function warmHall(all: SavedMedicine[]): void {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const idle = (f: () => void) => 'requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 300), on = { capture: true, passive: true };
  let held = false, quiet = performance.now() + 2500;
  const touch = (down: boolean) => () => { held = down; quiet = Math.max(quiet, performance.now() + 2000); };
  addEventListener('pointerdown', touch(true), on); addEventListener('pointerup', touch(false), on); addEventListener('pointercancel', touch(false), on);
  found.onChange(() => { quiet = performance.now() + 5500; }); // the find plays first
  const free = () => !held && !document.hidden && performance.now() > quiet;
  const look = () => { if (!free()) setTimeout(look, 400); else idle(() => { if (free()) void import('./ui/hall.ts').then(p => p.warmPaper()).catch(() => {}); else look(); }); };
  look();
}

const lost = () => { body.dataset.view = 'table'; el.innerHTML = '<section class="fail"><h1>The saved results did not load</h1><p>Check your connection, then reload the page.</p></section>'; };
history.scrollRestoration = 'manual';
body.dataset.view = /^#\/medicines/.test(location.hash) ? 'room' : /^#\/check/.test(location.hash) ? 'live' : 'table';
try {
  if(!location.hash || location.hash==='#/')void import('./ui/table.ts').catch(()=>{});
  const r = await fetch('/data/medicines.json'); if (!r.ok) throw new Error(String(r.status));
  const all = (await r.json() as SavedData).medicines;
  all.forEach(m=>{verifyReview(m);reviewCoverage(m)});
  addEventListener('hashchange', () => void show(all));
  await show(all);
  mountEnding(all);
  // Two frames after the first screen is up, so its first paint is not held back.
  requestAnimationFrame(() => requestAnimationFrame(() => warmHall(all)));
} catch (e) { console.warn(e); if (!view) lost(); }

