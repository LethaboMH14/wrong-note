/** What is left, and who it is for. Every count comes from the saved data. */
import type { SavedMedicine } from './core/saved.ts';
import { PERSON, WAITING } from './ui/words.ts';

export function tally(all: SavedMedicine[]) {
  const texts = all.flatMap(m => m.passages), alarms = all.flatMap(m => m.results.flatMap(r => r.alarms)), findings = all.flatMap(m => m.findings);
  const each = [...new Set(all.map(m => m.passages.length))];
  return { unknown: all.flatMap(m=>m.results).filter(r=>r.status==='cannot-tell'||r.status==='failed').length, matched: all.flatMap(m=>m.results).filter(r=>r.status==='none').length, medicines: all.length, texts: texts.length, languages: Math.max(...texts.map(c => c.passages.length)), alarms: alarms.map(a => a.kept), all: alarms.length, kept: alarms.filter(a => a.kept).length, dropped: alarms.filter(a => !a.kept).length,
    each: each.length === 1 ? String(each[0]) : `up to ${Math.max(...each)}`, holders: all.filter(m => m.findings.length), sure: findings.filter(f => f.confirmedBy === 'person').length, findings: findings.length };
}
const list = (a: Node[]) => a.flatMap((n, i) => i === 0 ? [n] : [i === a.length - 1 ? ' and ' : ', ', n]);
const p = (...kids: (Node | string)[]) => { const e = document.createElement('p'); e.append(...kids); return e; };

export function mountEnding(all: SavedMedicine[]): void {
  const t = tally(all), end = document.getElementById('end')!, scope = document.getElementById('scope')!;
  const links = t.holders.map(m => { const a = document.createElement('a'); a.href = `#/m/${m.id}`; a.textContent = m.name; return a; });
  const h = document.createElement('h2'); h.id = 'end-title'; h.innerHTML = `<span>${t.all} alarms.</span> <span>${t.dropped} dropped.</span> <span class="end__lit">${t.kept} left.</span>`;
  const standing = t.sure === 0 ? WAITING : t.sure === t.findings ? PERSON : `A person has compared the official pages for ${t.sure}. The other ${t.findings - t.sure} are waiting for a person.`;
  const words = document.createElement('div'); words.className = 'end__words';
  words.append(h, p(`We compared ${t.texts} pieces of text from ${t.medicines} medicines, in up to ${t.languages} languages. The ${t.kept} are in `, ...list(links), `. ${standing}`),
    p(`In ${t.matched} passages no alarm remained after the software checks. Another ${t.unknown} were inconclusive. The remaining ${t.texts-t.unknown-t.matched} passages account for the ${t.kept} differences.`), p('A difference in print does not establish which version is right. The original pages are available with each finding.'), p('Made for the teams who keep a medicine’s official text the same in every language.'));
  const restart=document.createElement('button');
  restart.textContent='Restart the hunt';restart.className='restart';
  restart.onclick=()=>{try{sessionStorage.removeItem('wn-found')}catch{/* private browser */}history.replaceState(null,'','#/');scrollTo(0,0);location.reload()};
  words.append(restart);end.replaceChildren(words); end.hidden = false;
  scope.textContent = `We compared ${t.each} pieces of text from each medicine, not the whole document.`;
}
