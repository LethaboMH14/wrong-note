import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { SavedData } from '../src/core/saved.ts';
import { saysExactly, slipOf } from '../src/ui/words.ts';

const { medicines } = JSON.parse(readFileSync(new URL('../public/data/medicines.json', import.meta.url), 'utf8')) as SavedData;
const all = medicines.flatMap(m => m.findings.map(f => ({ m, f })));
const WANT: Record<string, string> = {
  'entresto es 5,7': 'The 1 is missing', 'entresto it 4,4': 'A space in the wrong place', 'entresto pl 0,75': 'A 5 in place of a 2', 'ozempic it -4,49': 'An extra 4',
  'eliquis pl 4.4': 'It points to itself', 'lixiana pl 4.4': 'It points to itself', 'jardiance pl OATP1B1/1B': 'The last 3 is missing', 'keppra it 7,8': 'The minus sign is missing',
};

test('each mistake is named from its two printed values', () => {
  for (const { m, f } of all) { const key = `${m.id} ${f.lang} ${f.printed}`; if (key in WANT) expect(slipOf(m, f), key).toBe(WANT[key]); }
  expect(all.filter(({ m, f }) => `${m.id} ${f.lang} ${f.printed}` in WANT).length).toBeGreaterThan(5);
});
test('the language named beside the usual value really prints it like that', () => {
  for (const { m, f } of all) {
    const lang = saysExactly(m, f).split('. ')[1]!, text = m.passages.find(c => c.id === f.caseId)!.passages;
    const name = lang.split(' ')[0], code = ({ English: 'en', German: 'de', Spanish: 'es', French: 'fr', Italian: 'it', Polish: 'pl', Portuguese: 'pt' } as Record<string, string>)[name!];
    const same = (s: string) => s.replace(/[\u2011\u2212\u2013]/g, '-').replace(/[\s\u00a0\u202f\u2009]+/g, ' ');
    expect(same(text.find(p => p.lang === code)!.text), f.id).toContain(same(f.majority));
  }
});
