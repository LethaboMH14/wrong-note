import { parsePrinted, validReading } from './numbers.ts';
import type { Case, Reading, Result } from './types.ts';

/** Recognise only parallel class distributions. Never infer a lost digit or fill from a saved answer.
 * Require the same unique labels in the same order, and at least two validated AI readings in each language.
 * An incomplete paragraph or a paragraph containing any other numeric measures stays with the general checker. */
export function alignClassShares(c: Case, result: Result): boolean {
  const aligned: Reading[] = [];
  let order: string[] = [];
  for (const p of c.passages) {
    const matches = [...p.text.matchAll(/(?<![\d.,−–-])(\d+(?:[.,]\d+)?)\s*%/gu)];
    if (matches.length < 3 || matches.length > 8 || matches.length !== (p.text.match(/%/g) ?? []).length)
      return false;
    const labels: string[] = [];
    // A digit attached to a word before a percentage remains unassigned.
    // Preserve it in context. The coverage check still flags that language.
    const displaced = /\p{L}+\d\s+$/u;
    const accepted = new Set(
      result.readings
        .filter((x) => x.lang === p.lang && x.printed && validReading(x, p.text))
        .map((x) => x.printed),
    );
    const hits = new Set<string>();
    for (const [i, match] of matches.entries()) {
      const printed = match[1]!,
        value = parsePrinted(printed);
      if (value === null || value < 0 || value > 100) return false;
      const before = p.text.slice(0, match.index);
      // 'il1 4,4%' contains a displaced digit. Leave it in the quotation.
      if (
        /\d/.test(
          i === 0
            ? before
            : before.slice(matches[i - 1]!.index! + matches[i - 1]![0].length).replace(displaced, ''),
        )
      )
        return false;
      const end = matches[i + 1]?.index ?? p.text.length;
      const words = p.text.slice(match.index! + match[0].length, end);
      if (i === matches.length - 1 && /\d/u.test(words)) return false;
      const classes = [
        ...words.matchAll(
          /\b(?:class|classe|clase|Klasse|klasie)\s+(?:NYHA\/ROSS\s+)?(I{1,3}|IV|VI{0,3})\b|\b(I{1,3}|IV|VI{0,3})\s+klasie\b/gu,
        ),
      ];
      if (classes.length !== 1) return false;
      const label = classes[0]![1] ?? classes[0]![2]!;
      if (label !== ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][i]) return false;
      labels.push(label);
      const start = displaced.exec(before)?.index ?? match.index!;
      const quote = p.text.slice(
        start,
        match.index! + match[0].length + classes[0]!.index! + classes[0]![0].length,
      );
      const reading: Reading = {
        lang: p.lang,
        slot: 'class-' + label,
        kind: 'value',
        printed,
        number: value,
        unit: '%',
        quote,
      };
      if (!validReading(reading, p.text)) return false;
      if (accepted.has(printed)) hits.add(printed);
      aligned.push(reading);
    }
    if (labels.length !== (p.text.match(/\b(?:class|classe|clase|Klasse|klasie)\b/gu) ?? []).length) return false;
    if (hits.size < 2 || (order.length && labels.join() !== order.join())) return false;
    order = labels;
  }
  if (!order.length) return false;
  result.readings = aligned;
  result.slots = order.map((label) => ({ id: 'class-' + label, kind: 'value', about: 'Class ' + label + ' (%)' }));
  result.alignedByClass = true;
  return true;
}
