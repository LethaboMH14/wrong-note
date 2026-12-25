import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { keyOf } from '../src/core/numbers.ts';
import type { SavedData } from '../src/core/saved.ts';
import type { Reading } from '../src/core/types.ts';
import { HOME, noteOf, noteOfFinding, RATE, render, sheetHz, type Note } from '../src/ui/sound.ts';

const { medicines } = JSON.parse(readFileSync(new URL('../public/data/medicines.json', import.meta.url), 'utf8')) as SavedData;
const all = medicines.flatMap(m => m.findings.map(f => ({ m, f, id: `${m.id} ${f.lang} ${f.printed}` })));
const isOdd = (n: Note | null, col: number) => n !== null && (n.how !== 'pluck' || Math.abs(n.hz - HOME[col % HOME.length]!) > 1e-6);

/** Every saved reading, with what most languages print in the same place and whether our check kept it as a finding. */
const places = medicines.flatMap(m => m.results.flatMap(r => {
  const slots = [...new Set(r.readings.map(x => x.slot))];
  return slots.flatMap((slot, col) => {
    const here = r.readings.filter(x => x.slot === slot), votes = new Map<string, Reading[]>();
    for (const x of here) if (x.printed !== null) votes.set(keyOf(x), [...votes.get(keyOf(x)) ?? [], x]);
    const top = [...votes.values()].sort((a, b) => b.length - a.length)[0]; if (!top) return [];
    const f = (x: Reading) => m.findings.find(y => y.caseId === r.id && y.lang === x.lang && y.printed === x.printed);
    return here.map(x => ({ x, col, id: `${m.id} ${x.lang} ${x.printed}`, most: f(x)?.majority ?? (top.find(y => /\d/.test(y.printed!)) ?? top[0]!).printed!, kept: !!f(x) }));
  });
}));

describe('same number, same note', () => {
  test('over every saved reading, the odd notes are exactly the findings', () => {
    expect(places.length).toBeGreaterThan(5000);
    const odd = places.filter(p => isOdd(noteOf(p.col, p.x.kind, p.x.printed, p.most, p.kept), p.col)).map(p => p.id);
    expect([...new Set(odd)].sort()).toEqual(all.map(a => a.id).sort()); expect(odd.length).toBe(all.length);
  });
  test('without being told what was kept, it still accuses nobody else', () => {
    for (const p of places) if (isOdd(noteOf(p.col, p.x.kind, p.x.printed, p.most), p.col)) expect(p.kept, p.id).toBe(true);
  });
  test('the note moves by exactly the printed numbers', () => {
    expect(noteOf(0, 'value', '5,7', '15.7')!.hz).toBeCloseTo(293.333 * 5.7 / 15.7, 6);
    expect(noteOf(0, 'value', '5,7', '15.7')!.hz).toBeCloseTo(106.5, 1); expect(noteOf(0, 'value', '15,7', '15.7')).toEqual({ hz: 293.333, how: 'pluck' });
    for (const { m, f, id } of all) { const n = noteOfFinding(m, f)!, a = Number(f.printed.replace(',', '.').replace(/[\u2011\u2212]/g, '-')), b = Number(f.majority.replace(',', '.').replace(/[\u2011\u2212]/g, '-')); if (Number.isFinite(a) && Number.isFinite(b)) expect(n.hz / HOME[0], id).toBeCloseTo(Math.abs(a / b), 9); else expect(n.how, id).toBe('stop'); }
  });
  test('a lost minus sign runs backwards, a wrong name is a knock, a missing value is silence', () => {
    expect(noteOf(0, 'value', '7,8', '-7.8', true)).toEqual({ hz: 293.333, how: 'back' }); expect(noteOf(0, 'value', '7,8', '-7.8')).toBeNull();
    expect(noteOf(0, 'identifier', 'OATP1B1/1B', 'OATP1B1/1B3', true)?.how).toBe('stop'); expect(noteOf(0, 'identifier', 'OATP1B1/1B', 'OATP1B1/1B3')).toBeNull();
    expect(noteOf(3, 'value', null, '15.7')).toBeNull();
  });
  test('the same thing written another way never sounds wrong', () => {
    for (const [kind, a, b] of [['value', 'dos', '2'], ['identifier', 'SGLT-2', 'SGLT2'], ['value', 'Typ-2-Diabetes', '2'], ['identifier', 'AUC0-60 min', 'AUC0-60min']] as const) expect(isOdd(noteOf(0, kind, a, b), 0), a).toBe(false);
  });
  test('a kept mismatch never sounds in tune, even when it has no ratio to play', () => {
    for (const [a, b] of [['5 to 20', '5 to 10'], ['0', '4'], ['dos', '3']] as const) expect(noteOf(0, 'value', a, b, true)?.how, a).toBe('stop');
  });
  test('far out notes move by whole octaves into 80 to 3000 Hz', () => {
    const low = noteOf(0, 'value', '1', '100')!.hz, high = noteOf(3, 'value', '100', '1')!.hz;
    for (const hz of [low, high]) { expect(hz).toBeGreaterThanOrEqual(80); expect(hz).toBeLessThanOrEqual(3000); }
    expect(Math.log2(low / 2.93333) % 1).toBeCloseTo(0, 9); expect(Math.log2(88000 / high) % 1).toBeCloseTo(0, 9);
  });
  test('fifteen sheets, near is low and far is high', () => {
    const hz = Array.from({ length: 15 }, (_, i) => sheetHz(i / 14)); expect(new Set(hz).size).toBe(15); expect([...hz].sort((a, b) => a - b)).toEqual(hz); expect(sheetHz(NaN)).toBe(hz[0]);
  });
});

/** Pitch by lining the sound up with itself many periods later. Looks 3% either side of the rule, so a wrong pitch shows. */
function pitch(x: Float32Array, hz: number): number {
  const from = Math.round(.08 * RATE), size = Math.round(.12 * RATE), many = Math.round(.18 * hz);
  const same = (lag: number) => { let s = 0; const i0 = Math.floor(lag), t = lag - i0; for (let i = from; i < from + size; i++) s += x[i]! * (x[i + i0]! * (1 - t) + x[i + i0 + 1]! * t); return s; };
  let best = 0, at = 0; const centre = many * RATE / hz, reach = RATE / hz * .45; for (let lag = centre - reach; lag <= centre + reach; lag += .05) { const s = same(lag); if (s > best) { best = s; at = lag; } }
  return many * RATE / at;
}
describe('the made strings', () => {
  const notes = [...all.map(({ m, f, id }) => ({ id, n: noteOfFinding(m, f)! })), ...HOME.map(hz => ({ id: `home ${hz}`, n: { hz, how: 'pluck' } as Note }))];
  test('no jump at either end, never over 1, no gaps', () => {
    for (const { id, n } of [...notes, { id: 'clip', n: 'clip' as const }]) {
      const x = render(n); expect(x.every(Number.isFinite), id).toBe(true); expect(Math.abs(x[0]!), id).toBe(0); expect(Math.abs(x.at(-1)!), id).toBe(0);
      const top = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0); expect(top, id).toBeLessThanOrEqual(1); expect(top, id).toBeGreaterThan(.99);
      expect(x.slice(-48).reduce((a, v) => Math.max(a, Math.abs(v)), 0), id).toBeLessThan(.12);   // the last millisecond is already quiet
    }
  });
  test('the measured pitch is the pitch of the rule', () => {
    for (const { id, n } of notes) if (n.how === 'pluck') { const heard = pitch(render(n), n.hz); expect(Math.abs(1200 * Math.log2(heard / n.hz)), `${id}: ${heard}`).toBeLessThan(1); }   // a hundredth of a semitone
  });
  test('backwards means it ends loud, forwards means it starts loud', () => {
    const loud = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length), b = render({ hz: 293.333, how: 'back' }), f = render({ hz: 293.333, how: 'pluck' }), n = Math.round(.1 * RATE);
    expect(loud(b.slice(-n))).toBeGreaterThan(3 * loud(b.slice(0, n))); expect(loud(f.slice(0, n))).toBeGreaterThan(3 * loud(f.slice(-n)));
  });
  test('the same note is the same sound every time', () => { expect(render({ hz: 440, how: 'pluck' })).toEqual(render({ hz: 440, how: 'pluck' })); });
});

/** A pretend browser: it keeps the time and writes down what was asked of it. No sound comes out. */
type Started = { at: number; stop: number; hz: number; rate: number; ended: () => void };
async function browser({ allowed = true, saved = '' } = {}) {
  const started: Started[] = [], contexts: Ctx[] = [], on = new Map<string, ((e: unknown) => void)[]>(), store = new Map(saved ? [['wn-sound', saved]] : []);
  const listen = (map: typeof on) => (k: string, f: (e: unknown) => void, o?: { signal?: AbortSignal }) => { map.set(k, [...map.get(k) ?? [], f]); o?.signal?.addEventListener('abort', () => map.set(k, map.get(k)!.filter(g => g !== f))); };
  class Param { value = 1; cancelScheduledValues() {} setValueAtTime() {} linearRampToValueAtTime() {} }
  class Node_ { gain = new Param(); connect<T>(to: T): T { return to; } disconnect() {} }
  class Buffer_ { data: Float32Array; constructor(o: { length: number }) { this.data = new Float32Array(o.length); } copyToChannel(x: Float32Array) { this.data = x; } getChannelData() { return this.data; } }
  class Source extends Node_ { note: Started; constructor(_c: unknown, o: { playbackRate?: number }) { super(); this.note = { at: 0, stop: Infinity, hz: 0, rate: o.playbackRate ?? 1, ended: () => {} }; } start(at: number) { this.note.at = at; started.push(this.note); } stop(at: number) { this.note.stop = at; } addEventListener(_k: string, f: () => void) { this.note.ended = f; } }
  class Ctx { state = 'suspended'; currentTime = 0; sampleRate = RATE; destination = {}; heard = new Map<string, ((e: unknown) => void)[]>(); addEventListener = listen(this.heard); constructor() { contexts.push(this); }
    go(s: string) { this.state = s; for (const f of this.heard.get('statechange') ?? []) f({}); } async resume() { if (allowed) this.go('running'); else await new Promise(() => {}); } async suspend() { this.go('suspended'); } }
  const make = () => { const kids: { nodeValue?: string; textContent?: string }[] = [], attr = new Map<string, string>(), heard: typeof on = new Map(); return { kids, attr, heard, style: {}, hidden: false, textContent: '', get firstChild() { return kids[0]; }, get lastElementChild() { return kids.at(-1); }, append: (...k: typeof kids) => kids.push(...k), setAttribute: (k: string, v: string) => attr.set(k, v), addEventListener: listen(heard), closest: () => null, press() { for (const f of heard.get('click') ?? []) f({}); } }; };
  const doc = { hidden: false, createElement: make, createTextNode: (nodeValue: string) => ({ nodeValue }), addEventListener: listen(on) };
  vi.stubGlobal('document', doc); vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  for (const k of ['GainNode', 'StereoPannerNode', 'ConvolverNode', 'WaveShaperNode']) vi.stubGlobal(k, Node_);
  vi.stubGlobal('AudioContext', Ctx); vi.stubGlobal('AudioBuffer', Buffer_); vi.stubGlobal('AudioBufferSourceNode', Source); vi.stubGlobal('PointerEvent', class {}); vi.stubGlobal('KeyboardEvent', class {}); vi.stubGlobal('Element', class {});
  vi.resetModules(); const S = await import('../src/ui/sound.ts');
  return { S, started, contexts, store, doc, fire: (k: string, e: unknown = {}) => { for (const f of on.get(k) ?? []) f(e); }, button: () => S.soundButton() as unknown as ReturnType<typeof make> };
}
const A: Note = { hz: 293.333, how: 'pluck' }, B: Note = { hz: 106.497, how: 'pluck' }, says = (b: { kids: { nodeValue?: string }[]; attr: Map<string, string> }) => `${b.kids[0]!.nodeValue} ${b.attr.get('aria-pressed')}`;

describe('on, off and in between', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  test('nothing at all happens before a press', async () => {
    const { S, started, contexts, button } = await browser(), b = button();
    S.play(A)(); S.chord([A, null, B])(); S.playFind(B, [A, A])(); S.playRow(0); S.playTotals(99.9, 89.9); S.playClip(); S.playSheet(.5, B);
    expect([started.length, contexts.length, S.sound.on, says(b)]).toEqual([0, 0, false, 'Turn the sound on false']);
  });
  test('one press starts it with a chord, and every button and listener follows', async () => {
    const { S, started, contexts, store, button } = await browser(), a = button(), b = button(), heard: boolean[] = [], stop = S.sound.onChange(v => heard.push(v));
    a.press(); await vi.waitFor(() => expect(S.sound.on).toBe(true)); await S.sound.toggle; await vi.waitFor(() => expect(started.length).toBe(8));
    expect([contexts.length, says(a), says(b), store.get('wn-sound')]).toEqual([1, 'Sound is on true', 'Sound is on true', 'on']);
    await vi.waitFor(async () => { b.press(); await Promise.resolve(); expect(S.sound.on).toBe(false); });
    expect([says(a), says(b), store.get('wn-sound'), heard]).toEqual(['Turn the sound on false', 'Turn the sound on false', 'off', [true, false]]); stop();
  });
  test('it never says "on" while the browser keeps it silent', async () => {
    vi.useFakeTimers(); const { S, started, button } = await browser({ allowed: false }), b = button(), done = S.sound.toggle(); await vi.advanceTimersByTimeAsync(2000);
    expect([await done, S.sound.on, says(b), started.length]).toEqual([false, false, 'Turn the sound on false', 0]);
  });
  test('after a reload it waits for the first press and says so', async () => {
    const { S, started, contexts, fire, button } = await browser({ saved: 'on' }), b = button(); expect([contexts.length, says(b)]).toEqual([0, 'Turn the sound on false']);
    fire('keydown', { isTrusted: false }); expect(contexts.length).toBe(0);
    fire('pointerdown', { isTrusted: true, target: null }); await vi.waitFor(() => expect(says(b)).toBe('Sound is on true')); expect([S.sound.on, started.length]).toEqual([true, 0]);
  });
  test('the full find keeps its beats, and the page going away stops everything', async () => {
    const { S, started, contexts, doc, fire } = await browser(); await S.sound.toggle(); started.length = 0; S.playFind(B, [A, A, A, A]);
    const t = started[0]!.at, ms = started.map(s => Math.round((s.at - t) * 1000)); expect(ms.length).toBe(10); expect([ms[0], ms[5]]).toEqual([0, 1500]);
    [620, 690, 760, 830].forEach((want, i) => expect(Math.abs(ms[1 + i]! - want)).toBeLessThan(5)); [1500, 1528, 1556, 1584].forEach((want, i) => expect(Math.abs(ms[6 + i]! - want)).toBeLessThan(5));
    expect(started[5]!.stop - t).toBeCloseTo(2.4 + .09 + .02, 3); expect(started[6]!.stop).toBe(Infinity);   // the odd one is stopped, the others ring on
    doc.hidden = true; fire('visibilitychange'); expect(Math.max(...started.map(s => s.stop))).toBeLessThan(.1); await vi.waitFor(() => expect(contexts[0]!.state).toBe('suspended')); const n = started.length; S.play(A); expect(started.length).toBe(n);
    doc.hidden = false; fire('visibilitychange'); await vi.waitFor(() => expect(contexts[0]!.state).toBe('running')); expect(S.sound.on).toBe(true); expect(started.length).toBe(n);
  });
  test('a wild lamp never rings more than the limit, waits per number, and is quiet during a find', async () => {
    const { S, started, contexts } = await browser(); await S.sound.toggle(); started.length = 0; const c = contexts[0]!;
    for (let i = 0; i < 200; i++) { c.currentTime = i * .02; S.play({ hz: 200 + i % 40, how: 'pluck' }, { key: `n${i % 40}` }); }
    const at = (t: number) => started.filter(s => s.at <= t && s.stop > t).length; for (let t = 0; t < 4; t += .05) expect(at(t)).toBeLessThanOrEqual(S.MOST + 1);
    started.length = 0; c.currentTime = 10; for (let i = 0; i < 10; i++) S.play(A, { key: 'one' }); expect(started.length).toBe(1);
    S.playFind(B, [A]); const n = started.length; c.currentTime = 11; S.play(A, { key: 'two' }); expect(started.length).toBe(n); S.play(A); expect(started.length).toBe(n + 1);
  });
  test('two equal notes start whole periods apart, so they never cancel', async () => {
    const { S, started, contexts } = await browser(); await S.sound.toggle(); started.length = 0; for (let i = 0; i < 6; i++) { contexts[0]!.currentTime = 5 + i * .0137; S.play({ hz: 311.127, how: 'pluck' }); }
    for (const s of started) { const periods = (s.at - started[0]!.at) * 311.127; expect(Math.abs(periods - Math.round(periods))).toBeLessThan(1e-4); }
  });
});
