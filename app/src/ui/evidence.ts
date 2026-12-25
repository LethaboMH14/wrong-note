import type { Case, Lang, Result, Slot } from '../core/types.ts';
import type { SavedMedicine } from '../core/saved.ts';
import { squash, validReading } from '../core/numbers.ts';
import { h } from './element.ts';
import { LANG } from './words.ts';

type Decision = { choice: string; note: string };
const memory = new Map<string, Decision>();
export type Sources = { medicine?: SavedMedicine; pdf?: (lang: Lang) => string | undefined };

export function pageLinks(s: Sources, lang: Lang, pages: number[]) {
  const url = s.medicine?.pdf[lang]?.url ?? s.pdf?.(lang);
  if (!url || !/^(https:\/\/www\.ema\.europa\.eu\/|blob:)/.test(url)) return [];
  return pages.map((page) =>
    h(
      'a',
      { href: url + '#page=' + page, target: '_blank', rel: 'noopener noreferrer' },
      (s.medicine ? 'EMA' : 'PDF') + ' p. ' + page + ' ↗',
    ),
  );
}

export function proofSheet(c: Case, r: Result, s: Sources, origin: string) {
  const langs = c.passages.map((p) => p.lang);
  // The in-memory store retains a key only after an explicit save.
  const scope = JSON.stringify([origin, c, r, s.medicine?.pdf]);
  const noteKey = (slot: Slot, lang: Lang) => scope + JSON.stringify([slot.id, lang]);
  const dlg = h('dialog', { class: 'margin', 'aria-labelledby': 'margin-title' });
  const host = h('div', { class: 'matrix' }, h('p', {}, 'Open a value to check its source or leave a note.'), dlg);
  let trigger: HTMLButtonElement;
  dlg.onclose = () => trigger?.focus({ preventScroll: true });
  const close = () => dlg.close();

  function inspect(slot: Slot, lang: Lang, btn: HTMLButtonElement) {
    trigger = btn;
    const p = c.passages.find((v) => v.lang === lang)!;
    const x = r.readings.find((v) => v.slot === slot.id && v.lang === lang);
    const text = squash(p.text);
    const quote = x?.printed && validReading(x, p.text) ? squash(x.quote) : '';
    const at = quote ? text.indexOf(quote) : -1;
    const excerpt = h('blockquote', { lang });
    if (at >= 0) excerpt.append(text.slice(0, at), h('mark', {}, quote), text.slice(at + quote.length));
    else excerpt.textContent = p.text;
    const sources = h('div', { class: 'links' }, ...pageLinks(s, lang, p.pages));
    for (const f of s.medicine?.findings ?? []) {
      const page = f.caseId === c.id && f.pages.find((v) => v.lang === lang && p.pages.includes(v.page));
      if (page) {
        sources.prepend(
          h('a', { href: '/' + page.image, target: '_blank', rel: 'noopener' }, 'Saved page ' + page.page + ' ↗'),
        );
        break;
      }
    }
    const key = noteKey(slot, lang);
    const old = memory.get(key);
    const choice = h(
      'select',
      { id: 'decision', required: true },
      ...['Choose a decision', 'Difference visible', 'Same meaning', 'Needs a second look'].map((t, i) =>
        h('option', { value: i ? t : '' }, t),
      ),
    );
    choice.value = old?.choice ?? '';
    const note = h('textarea', {
      id: 'margin-note',
      rows: 3,
      maxlength: 600,
      placeholder: 'What did you see on the page?',
    });
    note.value = old?.note ?? '';
    const status = h('p', { role: 'status' }, old ? 'Recorded in this tab.' : '');
    const clear = h(
      'button',
      {
        type: 'button',
        class: 'text',
        hidden: !old,
        onclick: () => {
          memory.delete(key);
          note.value = choice.value = '';
          clear.hidden = true;
          btn.querySelector('.notation')?.remove();
          status.textContent = 'Note removed.';
          choice.focus();
        },
      },
      'Remove note',
    );
    const form = h(
      'form',
      {},
      h('label', { for: 'decision' }, 'Your reading'),
      choice,
      h('label', { for: 'margin-note' }, 'Margin note'),
      note,
      h(
        'p',
        { class: 'small' },
        'Kept in memory until reload. No submission or change to the official page review.',
      ),
      h('button', { class: 'go', type: 'submit' }, 'Save note'),
      clear,
      status,
    );
    form.onsubmit = (e) => {
      e.preventDefault();
      memory.set(key, { choice: choice.value, note: note.value.trim() });
      if (!btn.querySelector('.notation')) btn.append(h('small', { class: 'notation' }, 'Note'));
      clear.hidden = false;
      status.textContent = 'Saved in this tab · ' + choice.value;
    };
    dlg.replaceChildren(
      h('button', { type: 'button', class: 'text close', onclick: close }, 'Close ×'),
      h('p', { class: 'folio' }, c.medicine + ' · § ' + c.section + ' · ' + LANG[lang]),
      h('h2', { id: 'margin-title' }, slot.about),
      !quote
        ? h('p', {}, 'No verified quotation. Inspect the full excerpt below.')
        : h('p', {}, 'Quoted text highlighted'),
      excerpt,
      sources,
      s.medicine
        ? h('p', { class: 'small' }, 'EMA links open the current file. Page numbers refer to the archived copy.')
        : h('p', { class: 'small' }, 'Page numbers refer to the PDF you opened.'),
      form,
    );
    dlg.showModal();
    dlg.scrollTop = 0;
  }

  const table = h(
    'table',
    {},
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        h('th', { scope: 'col' }, 'Printed values'),
        ...langs.map((l) => h('th', { scope: 'col' }, LANG[l])),
      ),
    ),
  );
  const rows = h('tbody');
  for (const slot of r.slots) {
    const row = h(
      'tr',
      {},
      h('th', { scope: 'row' }, slot.about, r.unclear.includes(slot.id) && h('small', {}, 'Unresolved')),
    );
    for (const lang of langs) {
      const x = r.readings.find((v) => v.lang === lang && v.slot === slot.id);
      const odd = r.alarms.some(
        (a) =>
          a.kept && a.slot === slot.id && (a.lang === lang || (a.kind === 'differs' && a.majorityLang === lang)),
      );
      const btn = h(
        'button',
        { type: 'button', class: 'num' },
        h('span', { class: 'sr' }, LANG[lang] + ' ' + slot.about + ' '),
        h('span', {}, x?.printed ?? 'Missing'),
        x?.printed && x.unit && h('small', { class: 'unit' }, x.unit),
        odd && h('small', {}, 'differs'),
      );
      if (memory.size && memory.has(noteKey(slot, lang))) btn.append(h('small', { class: 'notation' }, 'Note'));
      btn.onclick = () => inspect(slot, lang, btn);
      row.append(h('td', { class: odd ? 'odd' : '' }, btn));
    }
    rows.append(row);
  }
  table.append(rows);
  host.append(
    h(
      'div',
      {
        class: 'readings',
        tabindex: 0,
        role: 'region',
        'aria-label': 'What each language prints. Scroll for more languages.',
      },
      table,
    ),
  );
  return host;
}
