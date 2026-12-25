import { squash, validReading } from './numbers.ts';
import type { Case, Reading, Result } from './types.ts';
import type { SavedMedicine } from './saved.ts';

function family(unit: string) {
  const u = unit.toLowerCase().trim().replaceAll(' ', '');
  if (['g', 'gram', 'grams', 'mg', 'microgram', 'micrograms', 'mcg', 'µg', 'μg'].includes(u)) return 'mass';
  if (u === '‰') return '%';
  return u;
}
/** Empty or incompatible evidence cannot establish agreement. Do not guess a missing unit. */
export function unaccounted(c: Case, r: Result) {
  // Count occurrences, including repeated digits. Surplus tokens are evidence to inspect, never extra votes.
  const digits = (s: string): string[] => s.match(/\d+/g) ?? [];
  return c.passages
    .filter((p) => {
      const remaining = digits(p.text);
      for (const x of r.readings.filter((v) => v.lang === p.lang)) {
        for (const token of digits(x.printed ?? '')) {
          const at = remaining.indexOf(token);
          if (at < 0) return true;
          remaining.splice(at, 1);
        }
      }
      return remaining.length > 0;
    })
    .map((p) => p.lang);
}

function supported(x: Reading, text: string) {
  if (!x.printed || !validReading(x, text)) return false;
  if (x.kind !== 'value') return true;
  const value = squash(x.printed);
  // A single separator before three digits may be a decimal or thousands mark.
  if (/^-?[1-9]\d{0,2}[.,]\d{3}$/.test(value)) return false;
  if (/\d/.test(value) && (x.number === null || !Number.isFinite(x.number))) return false;
  const unit = x.unit.trim().toLowerCase();
  const suffix = /^\s*(%|‰|(?:[µμmkn]?g|[mµμ]?l|mmol|mcg)(?![\p{L}]))/iu;
  const quote = squash(x.quote);
  const index = quote.indexOf(value);
  const tail = quote.slice(index + value.length);
  const observed = suffix.exec(tail)?.[1]?.toLowerCase();
  if (observed && unit.split('/')[0] !== observed) return false;
  if (suffix.test(unit) && !observed) return false;
  if (!unit && !tail.trim()) {
    const pos = squash(text).indexOf(quote);
    if (suffix.test(squash(text).slice(pos + quote.length))) return false;
  }
  return true;
}
export function unresolved(c: Case, r: Result, strict = false) {
  return r.slots
    .filter((s) => {
      const values = c.passages.map((p) => r.readings.find((x) => x.lang === p.lang && x.slot === s.id));
      if (values.some((x, i) => !x?.printed || (strict && !supported(x, c.passages[i]!.text)))) return true;
      return new Set((values as Reading[]).map((x) => family(x.unit))).size !== 1;
    })
    .map((s) => s.id);
}

/** Conservative display of historical checks. The archived alarm decisions and the owner's page reviews stay intact. */
export function reviewCoverage(m: SavedMedicine) {
  for (const r of m.results) {
    const c = m.passages.find((x) => x.id === r.id);
    if (!c) {
      r.status = 'cannot-tell';
      continue;
    }
    const gaps = unresolved(c, r, true);
    r.unaccounted = unaccounted(c, r);
    r.unclear = [...new Set([...r.unclear, ...gaps])];
    if (r.status !== 'none') continue;
    if (
      gaps.length ||
      r.unaccounted.length ||
      !r.slots.length ||
      r.alarms.some((a) => ['cut_or_missing_text', 'not_comparable'].includes(a.challenge?.reason ?? ''))
    )
      r.status = 'cannot-tell';
  }
}
