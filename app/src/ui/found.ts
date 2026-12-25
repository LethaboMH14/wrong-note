/** What this visitor has found, kept for this visit only. Nothing here says a person has confirmed a finding. */
const KEY = 'wn-found';
const read = (): string[] => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as string[]; } catch { return []; } };
const ids = new Set(read()), watchers = new Set<(id: string) => void>();

export const found = {
  has: (id: string) => ids.has(id),
  get size() { return ids.size; },
  add(id: string) {
    if (ids.has(id)) return;
    ids.add(id); try { sessionStorage.setItem(KEY, JSON.stringify([...ids])); } catch { /* private window: kept until the page closes */ }
    watchers.forEach(f => f(id));
  },
  /** Called after each new find. Returns the way to stop listening. */
  onChange(f: (id: string) => void) { watchers.add(f); return () => { watchers.delete(f); }; },
};
