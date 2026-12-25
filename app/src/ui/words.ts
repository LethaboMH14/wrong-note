/** Words that more than one screen says. One place, so the table, the room, the official pages and the live check never disagree. */
import type { Finding, SavedMedicine } from '../core/saved.ts';
import type { Lang } from '../core/types.ts';
import { squash } from '../core/numbers.ts';

export const LANG: Record<Lang, string> = { en: 'English', de: 'German', es: 'Spanish', fr: 'French', it: 'Italian', pl: 'Polish', pt: 'Portuguese' };
export const SAFETY = 'This checks printed text. Do not change your medicine because of it. Ask a pharmacist or doctor.';
export const SOURCE = 'Source: European Medicines Agency.';
/** Said beside every finding until the user has compared the pages. `confirmedBy` decides, never the design. */
export const WAITING = 'Found by our software. Waiting for a person to check it.';
export const PERSON = 'A person has compared the official pages.';
export const standing = (f: Finding) => f.confirmedBy === 'person' ? PERSON : WAITING;

const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen'];
export const countWord = (n: number) => COUNT[n] ?? String(n);
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The sentence a finding sits in, in the language that differs. */
const passageOf = (m: SavedMedicine, f: Finding) => m.passages.find(c => c.id === f.caseId)?.passages.find(p => p.lang === f.lang)?.text ?? '';

/** Which language prints `majority` exactly as written there. */
export function majorityLang(m: SavedMedicine, f: Finding): Lang {
  const alarm = m.results.find(r => r.id === f.caseId)?.alarms.find(a => a.kept && a.lang === f.lang && a.printed === f.printed);
  return alarm?.majorityLang ?? f.pages.find(p => p.lang !== f.lang)?.lang ?? 'en';
}

/** "Spanish prints 5,7. English prints 15.7." Names one language, because French prints 15,7 and not 15.7. */
export const saysExactly = (m: SavedMedicine, f: Finding) => `${LANG[f.lang]} prints ${f.printed}. ${LANG[majorityLang(m, f)]} prints ${f.majority}.`;

/** The mistake in a few plain words, worked out from the two printed values: "The 1 is missing". */
export function slipOf(m: SavedMedicine, f: Finding): string {
  if (f.kind === 'self-reference') return 'It points to itself';
  const a = squash(f.printed), b = squash(f.majority), da = a.replace(/\D/g, ''), db = b.replace(/\D/g, '');
  if (/\p{L}/u.test(b)) return b.startsWith(a) && b.length === a.length + 1 ? `The last ${b.slice(a.length)} is missing` : 'The name is different';
  if (da === db && a.startsWith('-') !== b.startsWith('-')) return b.startsWith('-') ? 'The minus sign is missing' : 'An extra minus sign';
  const without = (long: string, short: string) => [...long].findIndex((_, i) => long.slice(0, i) + long.slice(i + 1) === short);
  if (db.length === da.length + 1) {
    const i = without(db, da);
    if (i === 0 && new RegExp(`(^|\\D)${db[0]}\\s${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(passageOf(m, f))) return 'A space in the wrong place';
    if (i >= 0) return `The ${db[i]} is missing`;
  }
  if (da.length === db.length + 1) { const i = without(da, db); if (i >= 0) return `An extra ${da[i]}`; }
  if (da.length === db.length) { const at = [...da].flatMap((k, i) => k === db[i] ? [] : [i]); if (at.length === 1) return `A ${da[at[0]!]} in place of a ${db[at[0]!]}`; }
  return 'The numbers differ';
}
