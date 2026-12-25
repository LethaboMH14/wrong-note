import type { Place } from './main.ts';

const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** Goes from one screen to the next. The new screen has already been loaded when this runs, so a slow download is never hidden behind a movement.
 *  The page can be used all the way through: presses go straight to the new screen, and the first one ends the movement. */
export async function travel(from: Place | null, to: Place, swap: () => void): Promise<void> {
  if (from === null || document.hidden || !document.startViewTransition) { swap(); return; }
  const root = document.documentElement; root.dataset.travel = calm.matches ? 'calm' : `${from}-${to}`;
  const t = document.startViewTransition(swap), stop = new AbortController(), on = { capture: true, signal: stop.signal };
  const skip = () => t.skipTransition(); addEventListener('pointerdown', skip, on); addEventListener('keydown', skip, on); addEventListener('wheel', skip, { ...on, passive: true });
  t.ready.catch(() => {});
  t.finished.catch(() => {}).finally(() => { stop.abort(); delete root.dataset.travel; });
  await t.updateCallbackDone.catch(() => {});
}
