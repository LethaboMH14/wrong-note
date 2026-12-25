import type { Alarm, Reading } from './types.ts';
import { keyOf } from './numbers.ts';

/** Strict majority of at least three languages. English has no extra weight. */
export function vote(readings: Reading[]): { alarms: Alarm[]; unclear: string[] } {
  const alarms: Alarm[] = [], unclear: string[] = [];
  for (const slot of [...new Set(readings.map(r => r.slot))].sort()) {
    const found = readings.filter(r => r.slot === slot && r.printed !== null);
    const groups = Map.groupBy(found, keyOf);
    if (groups.size < 2) continue;
    const ranked = [...groups.values()].sort((a, b) => b.length - a.length || a[0]!.lang.localeCompare(b[0]!.lang));
    const top = ranked[0]!, base = { slot, about: '', majority: top[0]!.printed!, majorityLang: top[0]!.lang, support: top.length };
    if (found.length === 2) { const o = ranked[1]![0]!; alarms.push({ ...base, lang: o.lang, printed: o.printed!, kind: 'differs' }); continue; }
    if (top.length < 2 || top.length * 2 <= found.length) { unclear.push(slot); continue; }
    for (const o of ranked.slice(1).flat()) alarms.push({ ...base, lang: o.lang, printed: o.printed!, kind: 'outvoted' });
  }
  return { alarms, unclear };
}
