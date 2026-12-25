/** Movement for the table: curves, springs stepped by real time, and one clock that a press can send to the end.
 * Looked at first: motiondivision/motion and skevy/wobble (both MIT). The page needs forty lines of them, so these are written here and nothing is copied. */
export type Ease = (t: number) => number;

/** The same curve CSS calls cubic-bezier(x1, y1, x2, y2). */
export function bezier(x1: number, y1: number, x2: number, y2: number): Ease {
  const at = (a: number, b: number, t: number) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  return x => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 18; i++) { const d = at(x1, x2, t) - x; if (Math.abs(d) < 1e-4) break; if (d > 0) hi = t; else lo = t; t = (lo + hi) / 2; }
    return at(y1, y2, t);
  };
}
export const OUT = bezier(.23, 1, .32, 1), MOVE = bezier(.77, 0, .175, 1), DRAWER = bezier(.32, .72, 0, 1);

/** A weight on a spring. Stepped in slices of at most 8 ms, so a slow PC and a fast one feel the same. */
export class Spring {
  x: number; to: number; v = 0; k: number; d: number;
  constructor(x: number, k: number, d: number) { this.x = this.to = x; this.k = k; this.d = d; }
  step(dt: number): void {
    for (let left = Math.min(dt, .1); left > 1e-5; left -= .008) { const h = Math.min(left, .008); this.v += (this.k * (this.to - this.x) - this.d * this.v) * h; this.x += this.v * h; }
    if (this.still) { this.x = this.to; this.v = 0; }
  }
  get still(): boolean { return Math.abs(this.to - this.x) < .05 && Math.abs(this.v) < .8; }
  set(x: number): void { this.x = this.to = x; this.v = 0; }
}

type Track = { from: number; to: number; start: number; ms: number; ease: Ease };
/** Named numbers that travel. `T` lists them, for example x, y, turn. */
export class Mover<T extends Record<string, number>> {
  now: T; private tracks = new Map<keyof T, Track>();
  constructor(now: T) { this.now = now; }
  /** Starts from wherever the value is at this moment, so a new move never jumps. */
  go(to: Partial<T>, start: number, ms: number, ease: Ease = OUT): void {
    for (const [k, v] of Object.entries(to) as [keyof T, number][]) {
      if (v === undefined) continue; // A partial pose must leave every unspecified coordinate alone.
      if (ms <= 0) { this.now[k] = v as T[keyof T]; this.tracks.delete(k); } else this.tracks.set(k, { from: this.now[k] as number, to: v, start, ms, ease });
    }
  }
  step(t: number): boolean {
    for (const [k, a] of this.tracks) {
      if (t < a.start) { a.from = this.now[k] as number; continue; }
      const p = (t - a.start) / a.ms;
      this.now[k] = (p >= 1 ? a.to : a.from + (a.to - a.from) * a.ease(p)) as T[keyof T];
      if (p >= 1) this.tracks.delete(k);
    }
    return this.tracks.size > 0;
  }
  end(): void { for (const [k, a] of this.tracks) this.now[k] = a.to as T[keyof T]; this.tracks.clear(); }
}
