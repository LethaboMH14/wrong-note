import type { Reading } from './types.ts';

export const squash = (s: string) => s.replace(/[\s\u00a0\u202f\u2009]+/g, ' ').replace(/[\u2011\u2212\u2013]/g, '-').trim();

/** The number exactly as printed, or null when it is a word or malformed ("1 4,4"). Never repairs. */
export function parsePrinted(printed: string): number | null {
  const m = squash(printed).match(/-?\d[\d ., ]*/);
  if (!m) return null;
  const t = m[0].trim().replace(/[.,]$/, '');
  const body = t.replace(/^-/, '');
  const sign = t.startsWith('-') ? -1 : 1;
  if (/^[1-9]\d{0,2}([ .,]\d{3})+$/.test(body)) return sign * Number(body.replace(/[ .,]/g, ''));
  const big = body.match(/^([1-9]\d{0,2}(?:[ .]\d{3})+),(\d+)$/) ?? body.match(/^([1-9]\d{0,2}(?:[ ,]\d{3})+)\.(\d+)$/);
  if (big) return sign * Number(big[1]!.replace(/[ .,]/g, '') + '.' + big[2]);
  if (/^\d+([.,]\d+)?$/.test(body)) return sign * Number(body.replace(',', '.'));
  return null;
}

/** The quote must be in the passage, and the printed value must stand alone there. The passage is searched, not only the quote,
 * so a quote that starts inside a number ("5,7 %" out of "15,7 %") or just after a minus sign is refused. */
export function validReading(r: Reading, passage: string): boolean {
  if (r.printed === null) return true;
  const p = squash(r.printed), q = squash(r.quote);
  if (!p || !q) return false;
  for (const [before, after] of places(p, q, squash(passage))) {
    const glued = r.kind === 'identifier'
      ? /[\p{L}\d/]$/u.test(before) && /^[\p{L}\d]/u.test(p) || /[\p{L}\d]$/u.test(p) && /^[\p{L}\d/]/u.test(after)
      : /^-?\d/.test(p) && /\d[.,]?$/.test(before) || /\d$/.test(p) && /^[.,]?\d/.test(after)
        || /^\d/.test(p) && /(^|[^\d\p{L}\s])\s?-$|\s-$/u.test(before) // lost minus sign
        || /^\d{3}(?!\d)/.test(p) && /(^|[^\d.,])[1-9]\d{0,2} $/.test(before) // tail of "1 239"
        || /(^|[^\d.,])[1-9]\d{0,2}$/.test(p) && /^ \d{3}(?!\d)/.test(after); // head of "1 239"
    if (!glued) return true;
  }
  return false;
}

/** Every place where the value sits inside the quote, with the passage text around it. */
function* places(p: string, q: string, text: string): Generator<[string, string]> {
  for (let at = text.indexOf(q); at >= 0; at = text.indexOf(q, at + 1))
    for (let i = q.indexOf(p); i >= 0; i = q.indexOf(p, i + 1)) yield [text.slice(0, at + i), text.slice(at + i + p.length)];
}

const FACTOR: Record<string, number> = { '\u2030': 0.1, g: 1000, gram: 1000, grams: 1000, 'microgram': 0.001, micrograms: 0.001, mcg: 0.001, '\u00b5g': 0.001, '\u03bcg': 0.001 };

/** What two readings are compared on. */
export function keyOf(r: Reading): string {
  if (r.printed === null) return '';
  if (r.kind !== 'identifier' && r.number !== null) return String(Number((r.number * (FACTOR[r.unit.trim().toLowerCase()] ?? 1)).toPrecision(10)));
  return 'text:' + squash(r.printed).toLowerCase().replace(/ /g, '');
}
