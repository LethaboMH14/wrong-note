import { test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Mover } from '../src/ui/table-motion.ts';
import { huntsOf, singleOf, sumOf } from '../src/ui/table-data.ts';
import { tally } from '../src/ending.ts';
import type { SavedData } from '../src/core/saved.ts';
const { medicines } = JSON.parse(readFileSync('public/data/medicines.json', 'utf8')) as SavedData;
test('reduced motion preserves coordinates on a partial pose', () => {
  const m = new Mover({ x: 1, y: 2, s: 1 });
  m.go({ x: undefined, y: 4 }, 0, 0);
  expect(m.now).toEqual({ x: 1, y: 4, s: 1 });
});
test('every saved finding has a playable target and original source links', () => {
  const ids = [];
  for (const m of medicines) {
    for (const h of huntsOf(m)) {
      for (const t of h.targets) {
        ids.push(t.finding.id);
        expect(h.sheets[0]?.cells[t.col]).toBeTruthy();
        expect(singleOf(h, t.finding.lang, t.col)?.text).toBe(t.finding.printed);
        expect(t.finding.pages.length).toBeGreaterThanOrEqual(2);
        for (const p of t.finding.pages) {
          expect(p.pdf).toBe(m.pdf[p.lang]!.url + '#page=' + p.page);
          expect(p.mark?.length).toBe(4);
          expect(readFileSync('public/' + p.image).length).toBeGreaterThan(0);
        }
      }
      for (const s of h.sheets)
        for (const [i, cell] of s.cells.entries())
          if (cell) {
            const x = singleOf(h, s.lang, i)!;
            expect(x.before + x.loose + x.text + x.unit + x.after).toBe(
              h.case.passages.find((p) => p.lang === s.lang)!.text,
            );
          }
    }
  }
  expect(ids.sort()).toEqual(medicines.flatMap((m) => m.findings.map((f) => f.id)).sort());
});
test('the two totals and review counts come from the saved records', () => {
  const h = huntsOf(medicines.find((m) => m.id === 'entresto')!)[0]!;
  expect(h.targets).toHaveLength(2);
  for (const t of h.targets) expect(sumOf(h, t)).toMatchObject({ refTotal: 99.9, oddTotal: 89.9 });
  expect(tally(medicines)).toMatchObject({
    medicines: 15,
    texts: 300,
    all: 54,
    dropped: 46,
    kept: 8,
    matched: 265,
    unknown: 28,
  });
});
import { verifyReview } from '../src/core/reviews.ts';
import { reviewCoverage, unresolved } from '../src/core/comparison.ts';
test('review can only be retained for the exact record, sources and passage', () => {
  const original = medicines.find((m) => m.id === 'entresto')!;
  const m = structuredClone(original);
  verifyReview(m);
  expect(m.findings.every((f) => f.confirmedBy === 'person')).toBe(true);
  m.findings[0]!.pages[0]!.page++;
  verifyReview(m);
  expect(m.findings[0]!.confirmedBy).toBeNull();
  expect(m.findings[1]!.confirmedBy).toBe('person');
  m.passages[0]!.passages[0]!.text += ' changed';
  verifyReview(m);
  expect(m.findings[1]!.confirmedBy).toBeNull();
  m.passages[0]!.passages[0]!.text = original.passages[0]!.passages[0]!.text;
  verifyReview(m);
  expect(m.findings[1]!.confirmedBy).toBeNull();
});
test('coverage is conservative when a unit or a reading is missing', () => {
  const ms = structuredClone(medicines);
  ms.forEach(reviewCoverage);
  expect(tally(ms)).toMatchObject({ texts: 300, matched: 165, unknown: 128, kept: 8 });
  const m = ms[0]!,
    c = m.passages[0]!,
    r = m.results[0]!;
  const a = r.readings[0]!;
  a.unit = 'mg';
  expect(unresolved(c, r)).toContain(a.slot);
  a.unit = '%';
  a.printed = null;
  expect(unresolved(c, r)).toContain(a.slot);
});
import { alignClassShares } from '../src/core/class-shares.ts';
test('class alignment recovers only readings printed with unambiguous labels', () => {
  const c = medicines.find((m) => m.id === 'entresto')!.passages[0]!;
  const result = structuredClone(medicines.find((m) => m.id === 'entresto')!.results[0]!);
  result.readings = result.readings.filter((x) => !['14.4', '14,4', '4,4'].includes(x.printed ?? ''));
  for (const x of result.readings) if (x.lang === 'es') x.unit = '';
  expect(alignClassShares(c, result)).toBe(true);
  expect(result.readings).toHaveLength(20);
  expect(result.readings.find((x) => x.slot === 'class-III' && x.lang === 'it')?.quote).toContain('il1 4,4%');
  for (const text of [
    '12 mg ' + c.passages[0]!.text,
    c.passages[0]!.text.replace('class III', 'class II'),
    c.passages[0]!.text.replace('0.5%', '0.5'),
  ]) {
    const changed = structuredClone(c);
    changed.passages[0]!.text = text;
    expect(alignClassShares(changed, result)).toBe(false);
  }
  expect(alignClassShares(c, { ...result, readings: [] })).toBe(false);
});
