import type { Alarm, Case, Reading } from './types.ts';

const round = (n: number) => Number(n.toFixed(4));
export const sumProof = (by: Record<string, number[]>): Record<string, number> =>
  Object.fromEntries(Object.entries(by).map(([l, v]) => [l, round(v.reduce((a, b) => a + b, 0))]));

/** Percentages that add to about 100 in the majority language and clearly do not in the odd one. */
export function percentProof(a: Alarm, readings: Reading[]): string | undefined {
  const of = (l: string) => readings.filter(r => r.lang === l && r.unit === '%' && r.number !== null).map(r => r.number!);
  const x = of(a.lang), y = of(a.majorityLang);
  if (x.length < 3 || x.length !== y.length) return undefined;
  const s = sumProof({ x, y });
  return Math.abs(s.y! - 100) <= 0.5 && Math.abs(s.x! - 100) > 1 ? `adds up to ${s.x}, against ${s.y}` : undefined;
}

const WORD = '(?:sections?|rubriques?|Abschnitt(?:e|en)?|secci(?:\u00f3n|ones)|paragraf[oi]|punkt(?:y|ach|ami|u|\u00f3w)?|sec(?:\u00e7\u00e3o|\u00e7\u00f5es))';
const REF = new RegExp(WORD + '\\s+(\\d\\.\\d(?:\\s*(?:,|and|et|und|y|e|i|oraz|or|ou|oder|o|lub)\\s*\\d\\.\\d)*)', 'giu');
const refs = (t: string) => [...t.matchAll(REF)].flatMap(m => m[1]!.match(/\d\.\d/g) ?? []);

/** A section that sends the reader to itself, where at least two other languages do not. */
export function selfReferences(c: Case): Alarm[] {
  const all = c.passages.map(p => ({ lang: p.lang, refs: refs(p.text) }));
  const self = all.filter(p => p.refs.includes(c.section)), other = all.filter(p => p.refs.length && !p.refs.includes(c.section));
  if (other.length < 2 || other.length <= self.length) return [];
  return self.map(p => {
    const expected = other[0]!.refs.filter(x => !p.refs.includes(x)).join(', ') || other[0]!.refs.join(', ');
    return { slot: 'self-reference', about: 'section reference', lang: p.lang, printed: c.section, majority: expected, majorityLang: other[0]!.lang, support: other.length, kind: 'self-reference' as const, proof: `section ${c.section} sends the reader to section ${c.section}` };
  });
}
