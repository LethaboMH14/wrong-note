/**
 * Sound, made in the browser from the printed numbers. No recordings and no library.
 *
 * The rule: same number, same note. If a language prints a different number, its note moves by exactly that much:
 *     home note of the column x printed number / number most languages print
 * Spanish 5,7 against 15.7 is 106.5 Hz against 293.3 Hz. Nothing is tuned by ear to sound bad.
 * Two things are our choice, not the data's: which home note a column gets, and how loud each voice is.
 *
 * The string is the plain physics of a plucked string: every partial k at exactly k times the pitch, sized by where the string
 * is plucked, the high ones dying first. It is added up partial by partial, so the pitch is the rule's pitch and not a rounded one.
 * Looked at and not used: Tone.js (MIT, https://github.com/Tonejs/Tone.js), 77 KB zipped for one pluck; smplr (MIT,
 * https://github.com/danigb/smplr), fetches its samples from the network; Karplus-Strong, whose pitch is a whole number of samples.
 */
import { parsePrinted, squash } from '../core/numbers.ts';
import type { SavedMedicine, Finding } from '../core/saved.ts';

export type Note = { hz: number; how: 'pluck' | 'back' | 'stop' };
export type PlayOptions = { gain?: number; pan?: number; at?: number; pick?: number;
  /** Notes with a key are the lamp's: the same key waits before it can sound again, and all of them keep quiet during a find. */
  key?: string; wait?: number };
type Stop = () => void;

/** Shown beside the button, and read out as its description. */
export const LISTEN = 'Listen for the one that is out of tune.';
/** One home note for each number in a sentence, left to right: D A D A, the open fifths of an orchestra tuning up (2:3:4:6). */
export const HOME = [293.333, 440, 586.667, 880, 733.333, 1173.333] as const;
const LOW = 80, HIGH = 3000;
export const RATE = 48000;

// ---- the rule

const home = (col: number) => HOME[((col % HOME.length) + HOME.length) % HOME.length]!;
/** Whole octaves only, so the note keeps its name. No saved finding needs it today. */
const inRange = (hz: number) => { while (hz < LOW) hz *= 2; while (hz > HIGH) hz /= 2; return hz; };
const name = (s: string) => squash(s).toLowerCase().replace(/ /g, '');

/**
 * home note of the column x printed number / number most languages print. null means silence.
 * kept: true for a finding, false for everything else. The sound never accuses on its own: a name written another way
 * ("SGLT-2" for "SGLT2") or a hyphen that looks like a minus sign ("Typ-2-Diabetes") stays silent unless our check kept it.
 */
export function noteOf(col: number, kind: string, printed: string | null, most: string, kept?: boolean): Note | null {
  if (printed === null) return null;                                                        // not in this passage
  const at = home(col), isName = kind === 'identifier';
  if (squash(printed) === squash(most) || isName && name(printed) === name(most)) return ask({ hz: at, how: 'pluck' });
  const a = isName ? null : parsePrinted(printed), b = isName ? null : parsePrinted(most);
  if (a !== null && a === b && !kept) return ask({ hz: at, how: 'pluck' });                 // 15,7 and 15.7
  if (kept === false) return null;
  if (!a || !b || a === b) return kept ? ask({ hz: at, how: 'stop' }) : null;               // a name, a word or a zero has no ratio, so no pitch
  if (a * b < 0) return kept ? ask({ hz: inRange(at * Math.abs(a / b)), how: 'back' }) : null;    // a lost minus sign: the note runs backwards
  return ask({ hz: inRange(at * a / b), how: 'pluck' });
}
/** The odd note of a finding, with the kind looked up in the saved results. */
export function noteOfFinding(m: SavedMedicine, f: Finding, col = 0): Note | null {
  const r = m.results.find(x => x.id === f.caseId)?.readings.find(x => x.lang === f.lang && x.printed === f.printed);
  return noteOf(col, r?.kind ?? 'value', f.printed, f.majority, true);
}

// ---- the string

type Job = { hz: number; how: Note['how'] | 'clip'; pick: number; secs: number };
/** Small repeatable noise, so a sound is the same every time. */
const noise = (seed: number) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2147483648 - 1; };

/** Draws one sound in small steps, so it can be made while the page has nothing else to do. */
function* draw(rate: number, { hz, how, pick, secs }: Job): Generator<undefined, Float32Array<ArrayBuffer>> {
  const n = Math.round(secs * rate), x = new Float32Array(n), any = noise(7), ring = how === 'back' ? .35 : how === 'stop' ? .05 : 1;
  if (how === 'clip') {
    // A brass clip lets go (three short, uneven tones), then a sheet slides past (soft noise in small gusts).
    for (const [f, size, dies] of [[2110, .5, .03], [3370, .28, .02], [5240, .14, .012]] as const)
      for (let i = 0; i < n; i++) x[i]! += size * Math.sin(2 * Math.PI * f * i / rate) * Math.exp(-i / (rate * dies));
    yield; let slow = 0, slower = 0;
    for (let i = 0; i < n; i++) { const t = i / rate, r = any(); slow += (r - slow) * .34; slower += (slow - slower) * .09;
      const gust = t < .03 ? 0 : Math.sin(Math.PI * Math.min(1, (t - .03) / (secs - .03))) ** 1.5 * (.7 + .3 * Math.sin(t * 95) * Math.sin(t * 41)); x[i]! += (slow - slower) * gust * .5; }
  } else {
    for (let k = 1; k <= 24 && k * hz < 9000; k++) {
      const size = Math.sin(Math.PI * k * pick) / k ** 1.35 * Math.exp(-k * hz / 3800), w = 2 * Math.PI * k * hz / rate;
      const dies = 2.6 * ring * (293.333 / hz) ** .4 / (1 + .22 * (k - 1)), r = Math.exp(-6.91 / (rate * dies)), c = 2 * r * Math.cos(w), d = r * r;
      let y1 = 0, y2 = -size * Math.sin(w) / r; const end = Math.min(n, Math.ceil(dies * 1.4 * rate));  // past that it is 97 dB down
      for (let i = 0; i < end; i++) { x[i]! += y1; const y = c * y1 - d * y2; y2 = y1; y1 = y; }
      yield;
    }
    // A finger: the first moment is brighter and louder than the ring that follows. A stopped string is mostly the knock.
    let soft = 0; const knock = how === 'stop' ? .5 : .05;
    for (let i = 0; i < n; i++) { const t = i / rate; x[i]! *= .58 + .42 * Math.exp(-t / .16); if (t < .06) { soft += (any() - soft) * .22; x[i]! += knock * (soft * Math.exp(-t / .005) + .5 * Math.sin(2 * Math.PI * 170 * t) * Math.exp(-t / .016)); } }
  }
  const rise = rate * (how === 'clip' ? .001 : .004), fall = rate * Math.min(.05, secs / 3); let top = 0;
  for (let i = 0; i < n; i++) { x[i]! *= Math.min(1, i / rise, (n - 1 - i) / fall); top = Math.max(top, Math.abs(x[i]!)); }
  for (let i = 0; i < n; i++) x[i]! /= top || 1;
  return how === 'back' ? x.reverse() : x;
}
const SECS = { pluck: 2.4, back: .55, stop: .14, clip: .24 } as const, PICKS = [.2, .16, .26] as const;
const jobOf = (n: Note | 'clip', pick: number): Job => n === 'clip' ? { hz: 0, how: 'clip', pick, secs: SECS.clip } : { hz: n.hz, how: n.how, pick, secs: SECS[n.how] };
/** The finished samples of one note, between -1 and 1. For tests, and for a note that is needed before it was made. */
export function render(note: Note | 'clip', pick = .2, rate = RATE): Float32Array<ArrayBuffer> {
  const it = draw(rate, jobOf(note, pick)); for (;;) { const r = it.next(); if (r.done) return r.value; }
}
/** Small speakers lose low notes, so a low note is lifted a little: up to 1.7 times. */
const lift = (hz: number) => Math.min(1.7, Math.max(1, (293.333 / hz) ** .55));

// ---- made ahead, while nothing else happens

const here = typeof document !== 'undefined', can = here && typeof AudioContext !== 'undefined';
type Made = { n: Note | 'clip'; buffer: AudioBuffer };
type Work = { n: Note | 'clip'; pick: number };
const made = new Map<string, Made>(), todo = new Map<string, Work>();
let making: { key: string; n: Note | 'clip'; it: ReturnType<typeof draw> } | null = null, idling = false;
const nameOf = (n: Note | 'clip', pick: number) => n === 'clip' ? 'clip' : `${n.hz.toFixed(3)} ${n.how} ${pick}`;
function store(key: string, n: Note | 'clip', x: Float32Array<ArrayBuffer>): AudioBuffer {
  const buffer = new AudioBuffer({ length: x.length, numberOfChannels: 1, sampleRate: RATE }); buffer.copyToChannel(x, 0);
  if (made.size >= 48) made.delete(made.keys().next().value!);                              // about 22 MB, the least used goes first
  made.set(key, { n, buffer }); todo.delete(key); return buffer;
}
function later(n: Note | 'clip', pick: number = PICKS[0]): void {
  const key = nameOf(n, pick); if (!can || made.has(key) || todo.has(key)) return;
  todo.set(key, { n, pick }); if (wanted) idle();
}
/** Every note the page works out is remembered here and made once sound is on. */
function ask(n: Note): Note { later(n); return n; }
function idle(): void {
  if (idling || !todo.size && !making) return; idling = true;
  const work = (left: () => number) => { idling = false; if (typeof AudioBuffer === 'undefined') return;
    do {
      if (!making) { const next = todo.entries().next().value; if (!next) return; const { n, pick } = next[1]; making = { key: next[0], n, it: draw(RATE, jobOf(n, pick)) }; }
      const r = making.it.next(); if (r.done) { if (!made.has(making.key)) store(making.key, making.n, r.value); todo.delete(making.key); making = null; }
    } while (left() > 4);
    idle();
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(d => work(() => d.timeRemaining()), { timeout: 1500 });
  else setTimeout(() => { const t = performance.now(); work(() => 8 - (performance.now() - t)); }, 24);
}
/**
 * The samples of a note and how fast to play them. If a note is not made yet, the nearest made string is played a little faster or
 * slower, to exactly the asked pitch, and the note itself is made in the next idle moment. So nothing is late and no frame is lost.
 */
function samples(n: Note | 'clip', pick: number): [AudioBuffer, number] {
  const key = nameOf(n, pick), m = made.get(key); if (m) { made.delete(key); made.set(key, m); return [m.buffer, 1]; }
  if (n !== 'clip' && n.how === 'pluck') {
    let near: [AudioBuffer, number] | null = null, far = Math.log(1.7);
    for (const x of made.values()) if (x.n !== 'clip' && x.n.how === 'pluck') { const d = Math.abs(Math.log(n.hz / x.n.hz)); if (d < far) { far = d; near = [x.buffer, n.hz / x.n.hz]; } }
    if (near) { later(n, pick); return near; }
  }
  return [store(key, n, render(n, pick)), 1];
}

// ---- the way out: voices, a little room, and a ceiling

type Voice = { src: AudioBufferSourceNode; amp: GainNode; from: number; level: number; hz: number; ends: number };
type Out = { ctx: AudioContext; near: GainNode; far: GainNode; master: GainNode; end: WaveShaperNode };
/** At most this many strings ring at once. The oldest is let go first. */
export const MOST = 20;
let out: Out | null = null, wanted = false, asleep = false, told = false, quietUntil = 0, sleep: ReturnType<typeof setTimeout> | undefined, turning: Promise<boolean> | null = null;
const ringing = new Set<Voice>(), last = new Map<string, number>();
const live = () => wanted && out !== null && (out.ctx.state === 'running' || asleep);

function build(): Out {
  if (out) return out;
  let ctx: AudioContext; try { ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }); } catch { ctx = new AudioContext(); }
  const master = new GainNode(ctx, { gain: 1 }), near = new GainNode(ctx), far = new GainNode(ctx);
  // The ceiling: a straight line up to half, then a soft bend that can never pass .7, which is 3 dB below full.
  const curve = Float32Array.from({ length: 4097 }, (_, i) => { const v = i / 2048 - 1, a = Math.abs(v); return Math.sign(v) * (a < .5 ? a : .5 + .2 * Math.tanh((a - .5) / .2)); });
  const end = new WaveShaperNode(ctx, { curve });
  // A small bright room: noise that dies in .9 s and gets darker as it goes.
  const n = Math.round(ctx.sampleRate * .9), air = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: ctx.sampleRate });
  for (let side = 0; side < 2; side++) { const x = air.getChannelData(side), any = noise(11 + side); let y = 0; for (let i = 0; i < n; i++) { const t = i / n; y += (any() - y) * (.55 - .4 * t); x[i] = i < ctx.sampleRate * .008 ? 0 : y * Math.exp(-6.9 * t); } }
  const room = new ConvolverNode(ctx, { buffer: air });
  near.connect(master); far.connect(master); near.connect(new GainNode(ctx, { gain: .07 })).connect(room); far.connect(new GainNode(ctx, { gain: .26 })).connect(room);
  room.connect(master).connect(end).connect(ctx.destination);
  ctx.addEventListener('statechange', tell);
  return out = { ctx, near, far, master, end };
}
/** For the test page only: listens to exactly what goes to the speakers. */
export function meter(): AnalyserNode | null { if (!out) return null; const a = new AnalyserNode(out.ctx, { fftSize: 32768 }); out.end.connect(a); return a; }

/** A hand on the string: quiet within secs, now or at a later time. A string that is already being stopped is left alone. */
function release(v: Voice, secs = .06, at = 0): void {
  if (!out) return; const t = Math.max(out.ctx.currentTime, at), g = v.amp.gain; if (t >= v.ends) return;
  v.ends = t; g.cancelScheduledValues(t); g.setValueAtTime(v.level, t); g.linearRampToValueAtTime(0, t + secs); v.src.stop(t + secs + .02);
}
function ring(n: Note | 'clip', at: number, level: number, pan = 0, pick: number = PICKS[0], bus: 'near' | 'far' = 'near'): Voice {
  const o = out!, [buffer, playbackRate] = samples(n, pick), string = n !== 'clip' && n.how === 'pluck', hz = string ? n.hz : 0; if (string) level *= lift(hz);
  if (ringing.size >= MOST) { let old: Voice | null = null; for (const v of ringing) if (!old || v.from < old.from) old = v; if (old) { release(old, .008); ringing.delete(old); } }
  let from = Math.max(at, o.ctx.currentTime);
  // Two equal notes start whole periods apart (a few ms at most), so they add up instead of cancelling each other.
  if (string) for (const v of ringing) if (v.ends + .2 > from && Math.abs(v.hz - hz) < 1e-6) { from = v.from + Math.ceil((from - v.from) * hz - 1e-6) / hz; break; }
  const src = new AudioBufferSourceNode(o.ctx, { buffer, playbackRate }), amp = new GainNode(o.ctx, { gain: level }), side = new StereoPannerNode(o.ctx, { pan: Math.max(-1, Math.min(1, pan)) });
  const v: Voice = { src, amp, from, level, hz, ends: Infinity }; ringing.add(v);
  src.connect(amp).connect(side).connect(o[bus]); src.start(from);
  src.addEventListener('ended', () => { ringing.delete(v); side.disconnect(); }, { once: true });
  return v;
}
const soon = () => out!.ctx.currentTime + .012;
const stopper = (vs: Voice[]): Stop => () => { for (const v of vs) if (ringing.has(v)) release(v); };
const pickFor = (i: number) => PICKS[i % PICKS.length]!, panFor = (i: number, n: number) => n < 2 ? 0 : -.6 + 1.2 * i / (n - 1);
const nothing: Stop = () => {};
const ready = () => live() && !asleep;

// ---- what the pages call. While sound is off, none of this does anything.

export function play(note: Note, { gain = .12, pan = 0, at = 0, pick = .2, key, wait = .35 }: PlayOptions = {}): Stop {
  if (!ready()) return nothing;
  const now = out!.ctx.currentTime;
  if (key !== undefined) {
    if (now < quietUntil || now - (last.get(key) ?? -9) < wait) return nothing; last.set(key, now);
    // The lamp can cross many sheets fast. Three strings on one pitch are enough: the oldest is let go.
    const same = [...ringing].filter(v => Math.abs(v.hz - note.hz) < .01).sort((a, b) => a.from - b.from); for (const v of same.slice(0, Math.max(0, same.length - 2))) release(v, .2);
  }
  const near = PICKS.reduce((a, b) => Math.abs(b - pick) < Math.abs(a - pick) ? b : a);
  return stopper([ring(note, soon() + Math.max(0, at), gain, pan, near)]);
}
/** The same place in several languages, one after another, left to right. A language that does not print it is a silent beat. */
export function chord(notes: (Note | null)[], { gap = .09, gain = .12, at = 0 }: { gap?: number; gain?: number; at?: number } = {}): Stop {
  if (!ready()) return nothing;
  const t = soon() + Math.max(0, at); return stopper(notes.flatMap((n, i) => n ? [ring(n, t + i * gap, gain, panFor(i, notes.length), pickFor(i))] : []));
}
/** The find: odd alone at 0 ms, the others from 620, all together at 1500, the odd one stopped at 2400. Short: 0, 350, stopped at 700. */
export function playFind(odd: Note, others: Note[], short = false): Stop {
  if (!ready()) return nothing;
  for (const v of ringing) release(v, .08);
  samples(odd, PICKS[0]); others.forEach((n, i) => samples(n, pickFor(i)));   // anything still to be made is made before the clock starts
  const t = soon(), n = others.length, vs: Voice[] = [], loud = .34, soft = .36 / Math.max(3, n);
  // A note that runs backwards ends on its loudest moment, so it starts early enough for that moment to land on the beat.
  const early = odd.how === 'back' ? SECS.back : 0;
  quietUntil = t + (short ? .7 : 2.4); const stop = stopper(vs), end = () => { stop(); quietUntil = 0; };
  if (short) {
    const first = ring(odd, t, loud, 0); release(first, .09, t + .7); vs.push(first);
    others.forEach((o, i) => vs.push(ring(o, t + .35 + i * .028, soft, panFor(i, n), pickFor(i))));
    return end;
  }
  const alone = ring(odd, t, loud, 0); if (odd.how === 'pluck') release(alone, .2, t + 1.25); vs.push(alone);
  others.forEach((o, i) => { const v = ring(o, t + .62 + i * .07, soft, panFor(i, n), pickFor(i)); release(v, .2, t + 1.35); vs.push(v); });
  const clash = ring(odd, t + 1.5 - early, loud, 0); release(clash, .09, t + 2.4); vs.push(clash);
  others.forEach((o, i) => vs.push(ring(o, t + 1.5 + i * .028, soft, panFor(i, n), pickFor(i))));
  return end;
}
/** One note for a row of the sum, then the two totals. The second total falls short by exactly as much as the sum does. */
export function playRow(i: number): void { if (ready()) ring({ hz: home(i), how: 'pluck' }, soon(), .13, 0); }
export function playTotals(ref: number, odd: number): void {
  if (!ready() || !(ref > 0) || !(odd > 0)) return;
  const t = soon(); ring({ hz: 440, how: 'pluck' }, t, .17, -.25); ring({ hz: inRange(440 * odd / ref), how: 'pluck' }, t + .25, .21, .25);
}
/** A sheet comes off its clip. */
export function playClip(): void { if (ready()) ring('clip', soon(), .05, .15, PICKS[0], 'far'); }

/** Fifteen strings on five notes (D E F# A B), the near sheet low and the far sheet high. */
export const sheetHz = (t: number) => { const i = Math.round(Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0)) * 14); return HOME[0] / 2 * [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3][i % 5]! * 2 ** Math.floor(i / 5); };
/**
 * One hanging sheet brushed by the pointer: t is 0 near to 1 far. odd is noteOfFinding(medicine, finding), or null for a clean sheet.
 * A sheet plays what most languages print and what it prints, together. A clean sheet is one clean note.
 * A name that differs only knocks, and a lost minus sign only runs backwards: the clean note would hide them.
 */
export function playSheet(t: number, odd: Note | null): void {
  if (!ready()) return;
  const hz = sheetHz(t), key = `sheet ${hz.toFixed(1)}`, now = out!.ctx.currentTime; if (now - (last.get(key) ?? -9) < .14) return; last.set(key, now);
  const at = soon(), pan = .7 - 1.4 * Math.max(0, Math.min(1, t));
  if (!odd || odd.how === 'pluck') ring({ hz, how: 'pluck' }, at, .12, pan, PICKS[0], 'far');
  if (odd) ring({ hz: inRange(hz * (odd.how === 'stop' ? 1 : odd.hz / HOME[0])), how: odd.how }, at, odd.how === 'stop' ? .3 : .16, pan, PICKS[odd.how === 'pluck' ? 2 : 0], 'far');
}

// ---- on and off

const watchers = new Set<(on: boolean) => void>(), buttons = new Set<WeakRef<HTMLButtonElement>>();
const SAVED = 'wn-sound';
function remember(on: boolean): void { try { sessionStorage.setItem(SAVED, on ? 'on' : 'off'); } catch { /* storage is blocked: the choice lasts until a reload */ } }
const remembered = () => { try { return sessionStorage.getItem(SAVED) === 'on'; } catch { return false; } };
function paint(b: HTMLButtonElement): void {
  const on = live(); b.firstChild!.nodeValue = on ? 'Sound is on' : 'Turn the sound on'; b.setAttribute('aria-pressed', String(on));
  b.lastElementChild!.textContent = on ? 'Press to turn it off.' : LISTEN;
}
/** Tells everyone, only when what is true has changed. */
function tell(): void {
  const on = live(); if (on === told) return; told = on;
  for (const r of buttons) { const b = r.deref(); if (b) paint(b); else buttons.delete(r); }
  for (const f of [...watchers]) f(on);
}
/** Everything quiet within 50 ms, the room as well. Then the audio engine rests. */
function hush(rest: number, still: () => boolean): void {
  const { ctx, master } = out!, t = ctx.currentTime; for (const v of ringing) release(v, .04);
  master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(1, t); master.gain.linearRampToValueAtTime(0, t + .05);
  clearTimeout(sleep); sleep = setTimeout(() => { if (still()) void ctx.suspend(); }, rest);
}
async function wake(): Promise<boolean> {
  if (!can) return false; wanted = true; const { ctx, master } = build(); clearTimeout(sleep); asleep = false;
  // Without a press the browser may leave this waiting for ever. The button only says "on" once sound really runs.
  if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
  master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setValueAtTime(1, ctx.currentTime);
  for (const p of PICKS) for (const hz of HOME) later({ hz, how: 'pluck' }, p); later('clip'); for (let i = 0; i < 15; i++) later({ hz: sheetHz(i / 14), how: 'pluck' });
  idle(); tell(); return live();
}
/** Four numbers of a sentence, left to right, all in tune: what agreeing sounds like. */
function agree(): void {
  const four = HOME.slice(0, 4).map((hz): Note => ({ hz, how: 'pluck' })); for (const n of four) samples(n, PICKS[0]);
  const t = soon(); four.forEach((n, i) => { ring(n, t + i * .085, .1, -.4); ring(n, t + i * .085 + .028, .1, .4); });
}

export const sound = {
  /** True only while sound can really be heard. */
  get on(): boolean { return live(); },
  /** Must be called inside a click, tap or key press. Turning it on plays the agreeing chord. */
  toggle(): Promise<boolean> {
    return turning ??= (async () => {
      if (live()) { hush(250, () => !wanted); wanted = false; remember(false); tell(); return false; }
      const on = await wake(); remember(true); if (on && !document.hidden) agree(); return on;
    })().finally(() => { turning = null; });
  },
  onChange(f: (on: boolean) => void): Stop { watchers.add(f); return () => { watchers.delete(f); }; },
};

/** The same text button on every screen: "Turn the sound on" / "Sound is on". It takes its looks from the page around it. */
let count = 0;
export function soundButton(): HTMLButtonElement {
  const b = document.createElement('button'), more = document.createElement('span');
  b.type = 'button'; b.className = 'wn-sound'; b.style.minHeight = b.style.minWidth = '44px'; b.hidden = !can;
  more.hidden = true; more.id = `wn-sound-${++count}`; b.append(document.createTextNode(''), more); b.setAttribute('aria-describedby', more.id);
  // A mouse press may already start sound, so the chord is ready when the click arrives. A finger only counts when it lifts.
  b.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && !e.button && !live()) void build().ctx.resume().catch(() => {}); });
  b.addEventListener('click', () => { void sound.toggle(); });
  for (const r of buttons) if (!r.deref()) buttons.delete(r);
  buttons.add(new WeakRef(b)); paint(b); return b;                                          // held weakly: a button taken off the page can be forgotten
}

if (can) {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (live()) { hush(250, () => asleep); asleep = true; } }
    else if (asleep) void wake().then(on => { if (!on) arm(); });
  });
  // The four notes of the first chord are made early, so the answer to the press is not late.
  setTimeout(() => { for (const hz of HOME.slice(0, 4)) later({ hz, how: 'pluck' }); idle(); }, 2500);
  if (remembered()) arm();
}
/** Sound was on before a reload. The browser still wants a press, so the button says "Turn the sound on" until the first one. */
function arm(): void {
  const stop = new AbortController(), on = { signal: stop.signal, capture: true };
  const go = (e: Event) => {
    if (!e.isTrusted || e instanceof PointerEvent && (e.type === 'pointerdown') !== (e.pointerType === 'mouse') || e instanceof KeyboardEvent && ['Escape', 'Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) return;
    stop.abort(); if (live() || e.target instanceof Element && e.target.closest('.wn-sound')) return;   // the button does its own work
    void wake().then(ok => { if (!ok) arm(); });
  };
  for (const e of ['pointerdown', 'pointerup', 'keydown']) document.addEventListener(e, go, on);
}
