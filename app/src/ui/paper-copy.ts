/** Every sentence the hanging paper can say, in one place. The sheet, the caption and the plain list all read from here. */
import type { Finding, SavedMedicine } from '../core/saved.ts';
import type { Lang } from '../core/types.ts';

export type SheetState = 'confirmed' | 'waiting' | 'clear';
export type SheetCopy = {
  id: string; name: string; what: string; state: SheetState;
  /** What the sheet says about the result. */
  status: string;
  /** The finding shown first: a person-confirmed one if there is one. */
  lead: Finding | null;
  /** The lead finding in few words, for the slip and the caption. */
  short: string;
  /** Every finding, in full. */
  says: string[];
  /** "2 more on this sheet", or an empty string. */
  more: string;
  counts: string;
  /** "2 could not be decided", or an empty string. */
  undecided: string;
  date: string;
};

export const CLEAR = 'No mismatch confirmed in the passages we checked';
export const WAITING = 'Found by our check. Waiting for a person to compare the pages';
export const CONFIRMED = 'A person compared the official pages and confirmed this';
export const SAFETY = 'This checks printed text. Do not change your medicine because of it. Ask a pharmacist or doctor.';
export const SOURCE = 'Source: European Medicines Agency';

const LANGUAGE: Record<Lang, string> = { en: 'English', de: 'German', es: 'Spanish', fr: 'French', it: 'Italian', pl: 'Polish', pt: 'Portuguese' };
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** '2026-12-25' to '25 December 2026'. Anything else is shown as it was saved. */
export function plainDate(iso: string): string {
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + 'T12:00:00Z' : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function sheetCopy(m: SavedMedicine): SheetCopy {
  const confirmed = m.findings.filter(f => f.confirmedBy === 'person');
  const state: SheetState = confirmed.length ? 'confirmed' : m.findings.length ? 'waiting' : 'clear';
  const lead = confirmed[0] ?? m.findings[0] ?? null;
  const rest = m.findings.length - 1, open = m.results.filter(r => r.status === 'cannot-tell' || r.status === 'failed').length;
  return {
    id: m.id, name: m.name, what: cap(m.what.replace(/^an? /, '')), state,
    status: state === 'confirmed' ? CONFIRMED : state === 'waiting' ? WAITING : CLEAR,
    lead, short: lead ? `${LANGUAGE[lead.lang]} prints ${lead.printed} where most languages print ${lead.majority}` : '', says: m.findings.map(f => f.says),
    more: rest > 0 ? `${rest} more on this sheet` : '',
    counts: `${plural(m.passages.length, 'passage')}, ${plural(m.languages.length, 'language')}`,
    undecided: open ? `${open} could not be decided` : '',
    date: `Checked ${plainDate(m.checkedAt)}`,
  };
}

/** The line under the headline. Counts come from the data, never typed in. */
export function roomLine(all: SheetCopy[]): string {
  const c = all.filter(s => s.state === 'confirmed').length, w = all.filter(s => s.state === 'waiting').length;
  const say = (n: number) => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] ?? String(n);
  const parts: string[] = [];
  if (c) parts.push(`${say(c)} ${c === 1 ? 'is' : 'are'} orange: a person confirmed a mismatch.`);
  if (w) parts.push(`${say(w)} ${w === 1 ? 'has' : 'have'} a slip: found by our check, not yet compared by a person.`);
  if (!c && !w) parts.push('No mismatch is confirmed in the passages we checked.');
  return parts.join(' ');
}
