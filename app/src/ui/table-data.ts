/** Works out what the table shows, from saved data only. No page code here, so it can be tested alone. */
import type { Case, Lang, Reading, Result } from '../core/types.ts';
import type { Finding, SavedMedicine } from '../core/saved.ts';
import { parsePrinted } from '../core/numbers.ts';
import { percentProof, sumProof } from '../core/proof.ts';
import { LANG, capital, countWord } from './words.ts';

type Span = { start: number; end: number };
/** One number on one sheet. `text` is the exact slice of the official sentence. */
export type Cell = Span & { pre: string; loose: string; text: string; unit: string; after: string };
export type Sheet = { lang: Lang; page: number | null; lead: string; cells: (Cell | null)[]; tail: string };
export type Target = { finding: Finding; col: number };
/** One sentence laid out as sheets and columns, with the mistakes that can be found in it. */
export type Hunt = { case: Case; result: Result; cols: string[]; sheets: Sheet[]; targets: Target[] };

const GAP = '[\\s\\u00a0\\u202f\\u2009]+';
const pattern = (s: string) => s.trim().split(/[\s\u00a0\u202f\u2009]+/)
  .map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[-\u2011\u2212\u2013]/g, '[-\\u2011\\u2212\\u2013]')).join(GAP);

/** Every place where the printed value stands on its own inside its quote. */
function places(text: string, printed: string, quote: string): Span[] {
  const out: Span[] = [];
  for (const q of text.matchAll(new RegExp(pattern(quote), 'g')))
    for (const p of q[0].matchAll(new RegExp(pattern(printed), 'g'))) {
      const start = q.index + p.index, end = start + p[0].length;
      const before = text.slice(0, start), after = text.slice(end);
      if (/^\d/.test(p[0]) && /\d[.,]?$/.test(before) || /\d$/.test(p[0]) && /^[.,]?\d/.test(after)) continue;
      if (!out.some(o => o.start === start)) out.push({ start, end });
    }
  return out;
}

type Column = { id: string; at: Partial<Record<Lang, Span>> };

function columnsOf(c: Case, r: Result): Column[] {
  const last: Partial<Record<Lang, number>> = {};
  return r.slots.map(s => {
    const at: Column['at'] = {};
    for (const p of c.passages) {
      const x = r.readings.find(y => y.slot === s.id && y.lang === p.lang);
      if (!x?.printed || !/\d/.test(x.printed)) continue;
      const found = places(p.text, x.printed, x.quote), from = last[p.lang] ?? -1;
      const pick = found.find(f => f.start > from) ?? found[0];
      if (!pick) continue;
      at[p.lang] = pick; last[p.lang] = Math.max(from, pick.start);
    }
    return { id: s.id, at };
  });
}

/** The column a finding sits in. A wrong section number is found by its printed value, because code found it, not the reader. */
function slotOf(f: Finding, r: Result): string | null {
  const alarm = r.alarms.find(a => a.kept && a.lang === f.lang && a.printed === f.printed && r.slots.some(s => s.id === a.slot));
  if (alarm) return alarm.slot;
  const kinds = f.kind === 'self-reference' ? ['reference'] : ['value', 'identifier', 'reference'];
  return r.readings.find(x => kinds.includes(x.kind) && x.lang === f.lang && x.printed === f.printed)?.slot ?? null;
}

const inOrder = (cols: Column[], langs: Lang[]) => langs.every(l => {
  let end = -1;
  for (const c of cols) { const s = c.at[l]; if (!s) continue; if (s.start < end) return false; end = s.end; }
  return true;
});

function sheetOf(c: Case, lang: Lang, cols: Column[]): Sheet {
  const p = c.passages.find(x => x.lang === lang)!, spans = cols.map(k => k.at[lang] ?? null);
  const real = spans.filter(s => s !== null);
  let lead = p.text.slice(0, real[0]?.start ?? p.text.length), pre = '', loose = '', tail = '';
  // "il1 4,4": a digit cut off by a space belongs beside the number, exactly as it is printed.
  const cut = lead.match(/(\p{L}*)(\d+\s)$/u);
  if (real.length && cut) { lead = lead.slice(0, cut.index); pre = cut[1]!; loose = cut[2]!; }
  const cells = spans.map((s): Cell | null => {
    if (!s) return null;
    const next = real[real.indexOf(s) + 1], between = p.text.slice(s.end, next?.start ?? p.text.length);
    // Signs and closing marks stay beside the number, where they are printed.
    const unit = between.match(/^(?:[\s\u00a0\u202f]?[%\u2030])?(?:\s*[-\u2013.,;:)]+\s*$|[.,;:)]+(?=\s))?/)?.[0] ?? '';
    let after = between.slice(unit.length);
    const cell: Cell = { ...s, pre, loose, text: p.text.slice(s.start, s.end), unit, after };
    pre = loose = '';
    if (next) {
      const split = after.match(/^(.*[,;(]\s*)(\p{L}{0,3})(\d+\s|\s)$/su);
      if (split && split[2]) { cell.after = split[1]!; pre = split[2]; loose = split[3]!; }
      else { const digits = after.match(/(\p{L}*)(\d+\s)$/u); if (digits) { cell.after = after.slice(0, digits.index); pre = digits[1]!; loose = digits[2]!; } }
    } else if (after.length > 34) { tail = after; cell.after = ''; }
    return cell;
  });
  return { lang, page: p.pages[0] ?? null, lead, cells, tail };
}

const ORDER: Lang[] = ['en', 'es', 'fr', 'it', 'pl', 'de', 'pt'];
const MOST = 4;

function lay(c: Case, r: Result, findings: Finding[]): { hunt: Hunt; left: Finding[] } {
  const langs = c.passages.map(p => p.lang).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const all = columnsOf(c, r), ref = langs[0]!;
  const place = (k: Column) => k.at[ref]?.start ?? Object.values(k.at)[0]?.start ?? 0;
  const sorted = (ks: Column[]) => [...ks].sort((a, b) => place(a) - place(b) || a.id.localeCompare(b.id));
  let chosen: Column[] = [];
  const left: Finding[] = [], kept: { finding: Finding; id: string }[] = [];
  for (const f of findings) {
    const k = all.find(x => x.id === slotOf(f, r));
    if (k?.at[f.lang] && (chosen.includes(k) || inOrder(sorted([...chosen, k]), langs))) { if (!chosen.includes(k)) chosen.push(k); kept.push({ finding: f, id: k.id }); }
    else left.push(f);
  }
  const kinds = new Set(['value', ...chosen.map(k => r.slots.find(s => s.id === k.id)!.kind)]);
  const whole = (k: Column) => r.readings.every(x => x.slot !== k.id || x.printed === null || /\d/.test(x.printed) && k.at[x.lang]);
  const spare = sorted(all).filter(k => !chosen.includes(k) && kinds.has(r.slots.find(s => s.id === k.id)!.kind) && whole(k) && Object.keys(k.at).length * 2 > langs.length);
  const heart = chosen.length ? chosen.reduce((n, k) => n + place(k), 0) / chosen.length : 0;
  spare.sort((a, b) => Math.abs(place(a) - heart) - Math.abs(place(b) - heart) || a.id.localeCompare(b.id));
  for (const k of spare) if (chosen.length < MOST && inOrder(sorted([...chosen, k]), langs)) chosen.push(k);
  chosen = sorted(chosen);
  const cols = chosen.map(k => k.id);
  return { hunt: { case: c, result: r, cols, sheets: langs.map(l => sheetOf(c, l, chosen)), targets: kept.map(k => ({ finding: k.finding, col: cols.indexOf(k.id) })) }, left };
}

/** Sentences to show, most mistakes first. With no findings: every checked sentence that has numbers, the fullest first. */
export function huntsOf(m: SavedMedicine): Hunt[] {
  const pairs = m.passages.flatMap(c => { const r = m.results.find(x => x.id === c.id); return r ? [{ c, r }] : []; });
  const out: Hunt[] = [];
  for (const { c, r } of pairs) {
    let rest = m.findings.filter(f => f.caseId === c.id);
    while (rest.length) {
      const { hunt, left } = lay(c, r, rest);
      if (!hunt.targets.length) break;
      out.push(hunt); rest = left;
    }
  }
  if (out.length) return out.sort((a, b) => b.targets.length - a.targets.length);
  const words = (h: Hunt) => h.case.passages.reduce((n, p) => n + p.text.length, 0) / h.case.passages.length;
  return pairs.filter(({ r }) => r.status === 'none').map(({ c, r }) => lay(c, r, []).hunt)
    .sort((a, b) => b.cols.length - a.cols.length || words(a) - words(b));
}

export type Sum = { ref: Lang; odd: Lang; rows: { label: string; ref: string; odd: string; wrong: boolean }[]; refTotal: number; oddTotal: number };

/** Both columns, added up here from the printed numbers. Null when the numbers are not parts of one whole. */
export function sumOf(h: Hunt, t: Target): Sum | null {
  const slot = h.cols[t.col]!, alarm = h.result.alarms.find(a => a.slot === slot && a.lang === t.finding.lang);
  if (!alarm || !percentProof(alarm, h.result.readings)) return null;
  const share = (l: Lang) => h.result.readings.filter((x): x is Reading & { printed: string } => x.lang === l && x.unit === '%' && x.printed !== null && parsePrinted(x.printed) !== null);
  const ref = share('en').length && t.finding.lang !== 'en' && !h.targets.some(x => x.finding.lang === 'en') ? 'en' : alarm.majorityLang;
  const a = share(ref), b = share(t.finding.lang);
  if (a.length !== b.length || a.some(x => !b.some(y => y.slot === x.slot))) return null;
  const words = (x: Reading) => { const s = h.sheets.find(y => y.lang === ref)!, c = s.cells[h.cols.indexOf(x.slot)]; return (c ? c.after || s.tail : x.quote).replace(/[\s.,;]+$|\s+(and|y|et|e|i|a|und)\s*$/gu, '').trim(); };
  const short = a.map(x => words(x).match(/\bclass [IVX]+$/)?.[0]);
  const rows = a.map((x, i) => { const y = b.find(z => z.slot === x.slot)!; return { label: short.every(Boolean) ? capital(short[i]!) : words(x), ref: x.printed, odd: y.printed, wrong: x.slot === slot }; });
  const total = sumProof({ ref: a.map(x => parsePrinted(x.printed)!), odd: b.map(x => parsePrinted(x.printed)!) });
  return { ref, odd: t.finding.lang, rows, refTotal: total.ref!, oddTotal: total.odd! };
}

/** Rough width of a printed value in ems of the number face, for sizing the columns before the font is ready. */
export const widthOf = (s: string) => [...s].reduce((n, k) => n + (/[.,:]/.test(k) ? .25 : /[-\u2011\u2212\u2013]/.test(k) ? .3 : /[A-Z]/.test(k) ? .66 : /[a-z/]/.test(k) ? .46 : .53), 0);

/** What each language prints in that position. Used when there is nothing to add up. */
export const votesOf = (h: Hunt, t: Target) => h.sheets.map(s => ({ lang: s.lang, printed: s.cells[t.col]?.text ?? null, wrong: s.lang === t.finding.lang }));

/** One number on one sheet, with everything the sheet prints around it. Joined together these are the official sentence, letter for letter. */
export type Single = { lang: Lang; before: string; loose: string; text: string; unit: string; after: string };
export function singleOf(h: Hunt, lang: Lang, col: number): Single | null {
  const cell = h.sheets.find(s => s.lang === lang)?.cells[col], text = h.case.passages.find(p => p.lang === lang)?.text;
  if (!cell || text === undefined) return null;
  return { lang, before: text.slice(0, cell.start - cell.loose.length), loose: cell.loose, text: cell.text, unit: cell.unit, after: text.slice(cell.end + cell.unit.length) };
}

/** What most languages print in a column, as one of them prints it. */
export const mostOf = (h: Hunt, col: number): string => h.targets.find(t => t.col === col)?.finding.majority ?? h.sheets.find(s => s.cells[col])?.cells[col]?.text ?? '';

/** True when some sheets print a comma and others a point in the same number. Visitors take that for the mistake, so the page says it is not. */
export function marksDiffer(h: Hunt, col: number): [string, string] | null {
  const skip = h.targets.filter(t => t.col === col).map(t => t.finding.lang), seen = h.sheets.flatMap(s => s.cells[col] && !skip.includes(s.lang) ? [s.cells[col]!.text] : []);
  const comma = seen.find(x => /\d,\d/.test(x)), point = seen.find(x => /\d\.\d/.test(x));
  return comma && point && comma.replace(',', '.') === point ? [comma, point] : null;
}

/** A second plain sentence, only where the printed page itself supports one. */
export function because(h: Hunt, t: Target): string | null {
  if (t.finding.kind === 'self-reference') return `This is section ${h.case.section}, and it tells the reader to see section ${t.finding.printed}.`;
  const s = h.sheets.find(x => x.lang === t.finding.lang)!, c = s.cells[t.col];
  if (c && /\d/.test(c.loose)) return `The page prints \u201c${c.pre}${c.loose}${c.text}${c.unit}\u201d. It looks like a typing slip.`;
  return outside(h, t);
}

/** A result, "95 %", then the two ends of its range: the result has to lie inside. Said only when it does in the other language and does not in this one. */
function outside(h: Hunt, t: Target): string | null {
  const row = (lang: Lang) => h.sheets.find(x => x.lang === lang)!.cells, mine = row(t.finding.lang), ref = h.sheets.find(x => x.cells[t.col]?.text === t.finding.majority);
  if (mine.length !== 4 || t.col < 2 || !ref) return null;
  const four = (cells: (Cell | null)[]) => cells.map(k => k ? parsePrinted(k.text) : null);
  const holds = ([x, share, lo, hi]: (number | null)[]) => x === null || share !== 95 || lo === null || hi === null ? null : lo! <= x! && x! <= hi!;
  if (holds(four(ref.cells)) !== true || holds(four(mine)) !== false) return null;
  return `In ${LANG[t.finding.lang]} the range goes from ${mine[2]!.text} to ${mine[3]!.text}. The result, ${mine[0]!.text}, is not inside it.`;
}

/** "One sentence from the official text of a heart medicine, in five languages." */
export function openingLine(m: SavedMedicine, h: Hunt): string {
  const long = /[.!?]\s+\p{Lu}/u.test(h.case.passages.find(p => p.lang === 'en')?.text.replace(/\b(vs|approx)\./g, '') ?? '');
  const what = m.what.replace('heart failure medicine', 'heart medicine');
  return `${long ? 'A few lines' : 'One sentence'} from the official text of ${m.id === 'entresto' ? 'a heart medicine' : `${m.name}, ${what}`}, in ${countWord(h.sheets.length)} languages.`;
}

export const piecesOf = (m: SavedMedicine) => `${m.results.length} ${m.results.length === 1 ? 'piece' : 'pieces'} of text`;

/** What was checked, without letting an undecided passage pass for a matching one. */
export function checkedLine(m: SavedMedicine): string {
  const n = (s: string) => m.results.filter(r => r.status === s).length, matched = n('none'), open = n('cannot-tell'), failed = n('failed'), all = m.results.length;
  const langs = new Set(m.passages.flatMap(c => c.passages.map(p => p.lang))).size;
  return [`${piecesOf(m)}, ${langs} languages.`, matched === all ? 'No mismatch found.' : `${matched} with no mismatch found.`,
    open ? `${open} could not be decided.` : '', failed ? `${failed} did not finish.` : ''].filter(Boolean).join(' ');
}

export function dateWords(s: string | undefined): string | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
// kept until the new table is in place
export { LANG, capital, countWord } from './words.ts';
export const statement = (_h: Hunt, t: Target): string => `${LANG[t.finding.lang]} prints ${t.finding.printed}. The others print ${t.finding.majority}.`;
export const shortLine = openingLine;

