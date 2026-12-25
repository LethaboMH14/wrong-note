import './live.css';
import { uploadControls } from './uploads.ts';
import { soundButton } from './sound.ts';
import type { SavedMedicine } from '../core/saved.ts';
import type { Case, Judged, Lang, Result, Step } from '../core/types.ts';
import type { CheckLine as Line } from '../server/protocol.ts';

import { LANG, SAFETY } from './words.ts';
export { LANG, SAFETY };
const REASON: Record<string, string> = {
  same_value_written_differently: 'the same value, written another way',
  not_comparable: 'the two texts state different facts',
  cut_or_missing_text: 'part of one text was cut off',
  rounding: 'the numbers are rounded differently',
};

import { h } from './element.ts';
import { pageLinks, proofSheet, type Sources } from './evidence.ts';
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
/** Uploaded and official text can hold very long passages. Labels show the start only, always marked as cut. */
const start = (s: string, n: number) => (s.length > n ? s.slice(0, s.lastIndexOf(' ', n)) + ' …' : s);
const spokenFirst = (c: Case) => c.passages.find((p) => p.lang === 'en') ?? c.passages[0]!;

export async function* readLines(r: Response): AsyncGenerator<Line> {
  const rd = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { done, value } = await rd.read();
    buf += value ?? '';
    const parts = buf.split('\n');
    buf = done ? '' : parts.pop()!;
    for (const p of parts) if (p.trim()) yield JSON.parse(p) as Line;
    if (done) return;
  }
}

/** The outcome of one check, live or saved. Orange marks only alarms that were kept. */
export function resultView(
  c: Case,
  r: Result,
  note: string,
  sources: Sources = {},
  origin = 'saved',
): HTMLElement {
  const kept = r.status === 'failed' ? [] : r.alarms.filter((a) => a.kept),
    rejected = r.alarms.filter((a) => !a.kept),
    pending = r.unaccounted ?? [];
  const head = {
    mismatch: 'Differences to review',
    none: rejected.length ? 'No alarm retained after review by software' : 'No difference in the compared values',
    'cannot-tell': 'Cannot tell',
    failed: 'The check did not finish',
  }[r.status];
  const says = (a: Judged) =>
    a.kind === 'self-reference'
      ? `${LANG[a.lang]} sends the reader to section ${a.printed}, the section they are already in, where ${LANG[a.majorityLang]} prints ${a.majority}.`
      : `${LANG[a.lang]} prints ${a.printed} where ${LANG[a.majorityLang]} prints ${a.majority}.`;
  const how = (a: Judged) =>
    a.kind === 'differs'
      ? 'With just two versions there is no majority.'
      : ((a.proof?.startsWith('adds up') ? 'The percentage total ' + a.proof + '.' : a.proof) ??
        (a.kind === 'outvoted'
          ? `${a.support} languages agree on ${a.majority}.`
          : 'The text contradicts itself.'));
  return h(
    'section',
    { class: 'verdict', 'data-status': r.status },
    h(
      'p',
      { class: 'folio' },
      (sources.medicine?.name ?? c.medicine) + ' · § ' + c.section + ' · ' + c.passages.length + ' languages',
    ),
    h('h2', { tabindex: -1 }, head),
    h('strong', {}, note),
    r.status === 'failed' && h('p', {}, `${r.error ?? 'The AI service did not answer'}. No result was made.`),
    r.status === 'cannot-tell' &&
      !kept.length &&
      h(
        'p',
        {},
        'The available evidence could not settle this comparison. Inspect the excerpts before drawing conclusions.',
      ),
    r.unclear.length > 0 &&
      h(
        'p',
        {},
        r.unclear.length + (r.unclear.length === 1 ? ' comparison unresolved.' : ' comparisons unresolved.'),
      ),
    r.dropped.length > 0 &&
      h('p', {}, r.dropped.length + ' reader outputs rejected during validation. Check the source text below.'),
    pending.length > 0 &&
      h('p', {}, 'Unmatched digits need review in ' + pending.map((l) => LANG[l]).join(', ') + '.'),
    r.alignedByClass && h('p', {}, 'Class rows aligned by the labels and % signs in every source.'),
    r.status !== 'failed' && r.slots.length > 0 && proofSheet(c, r, sources, origin),
    ...kept.map((a) =>
      h(
        'p',
        { class: 'says' },
        h('strong', {}, says(a)),
        ' ',
        how(a),
        a.challenge?.disputed
          ? ' The second model suggested ' +
              REASON[a.challenge.reason] +
              '. The printed values still differ. Inspect the source.'
          : '',
      ),
    ),
    rejected.length > 0 &&
      h(
        'details',
        { class: 'rejected' },
        h('summary', {}, `${rejected.length} rejected ${rejected.length === 1 ? 'alarm' : 'alarms'}`),
        ...rejected.map((a) =>
          h(
            'p',
            {},
            `${says(a)} Rejected: ${REASON[a.challenge?.reason ?? ''] ?? a.challenge?.reason ?? 'not a mistake'}.`,
          ),
        ),
      ),
    h('p', { class: 'note' }, SAFETY),
  );
}

export function mountLive(
  el: HTMLElement,
  medicines: SavedMedicine[],
  opts: { medicine: string; caseId?: string; onBack(): void; onChange?(medicine: string, caseId: string): void },
): { destroy(): void } {
  let med = medicines.find((m) => m.id === opts.medicine) ?? medicines[0]!,
    ctl: AbortController | null = null,
    clock = 0;
  let c = med.passages.find((p) => p.id === opts.caseId) ?? med.passages[0]!;
  const out = h('div', { class: 'out' }),
    status = h('p', { class: 'sr', 'aria-live': 'polite' });
  let custom = false,
    available = true;
  let full = c;
  const sources = (): Sources => (custom ? { pdf: file.pdf } : { medicine: med });
  const section = h('select', {
    id: 'wn-section',
    onchange: () => {
      c = med.passages.find((p) => p.section === section.value)!;
      fill();
    },
  });
  const languages = h('fieldset', { class: 'languages' });
  function chooseLanguages() {
    const selected = [...languages.querySelectorAll('input:checked')].map((e) => (e as HTMLInputElement).value);
    c = { ...full, passages: full.passages.filter((p) => selected.includes(p.lang)) };
    idle();
    if (c.passages.length < 2) {
      go.disabled = true;
      out.prepend(h('p', { role: 'alert' }, 'Choose at least two languages.'));
    }
  }
  function resetLanguages() {
    full = c;
    languages.replaceChildren(
      h('legend', {}, 'Languages'),
      ...full.passages.map((p) =>
        h(
          'label',
          {},
          h('input', { type: 'checkbox', value: p.lang, checked: true, onchange: chooseLanguages }),
          LANG[p.lang],
        ),
      ),
    );
    idle();
  }
  const medSel = h(
    'select',
    {
      id: 'wn-med',
      onchange: () => {
        med = medicines.find((m) => m.id === medSel.value)!;
        c = med.passages[0]!;
        fill();
      },
    },
    ...medicines.map((m) => h('option', { value: m.id }, m.name)),
  );
  const caseSel = h('select', {
    id: 'wn-case',
    onchange: () => {
      c = med.passages.find((p) => p.id === caseSel.value)!;
      resetLanguages();
    },
  });
  const go = h(
    'button',
    {
      class: 'go',
      type: 'button',
      onclick: () => (ctl ? (idle(), (status.textContent = 'Stopped. No new result.')) : void run()),
    },
    'Check it now',
  );
  const stop = () => {
    ctl?.abort();
    ctl = null;
    clearInterval(clock);
    go.textContent = 'Check it now';
    file.box.inert = false;
    languages.disabled = section.disabled = medSel.disabled = caseSel.disabled = false;
  };
  const saved = () => {
    if (custom || c.passages.length !== full.passages.length) return null;
    const r = med.results.find((x) => x.id === c.id);
    return (
      r &&
      h(
        'button',
        {
          class: 'text',
          type: 'button',
          onclick: () => {
            stop();
            out.replaceChildren(
              resultView(
                c,
                r,
                `Saved result from ${day(med.checkedAt)}, not live. Saved AI output. Page reviews are shown separately on the light table.`,
                sources(),
              ),
              h('button', { class: 'text', onclick: idle }, 'Back to excerpts'),
            );
            out.querySelector('h2')?.focus();
          },
        },
        `Show the saved result from ${day(med.checkedAt)}`,
      )
    );
  };
  const texts = () =>
    c.passages.map((p) =>
      h(
        'li',
        { 'data-lang': p.lang },
        h('b', {}, LANG[p.lang] + (p.pages.length ? ' · p. ' + p.pages.join(', ') : '')),
        h('span', { class: 'state' }),
        h('p', { lang: p.lang }, p.text),
        h('div', { class: 'links' }, ...pageLinks(sources(), p.lang, p.pages)),
      ),
    );

  const pickers = h(
    'div',
    { class: 'choices' },
    h('label', { for: 'wn-med' }, 'Medicine'),
    medSel,
    h('label', { for: 'wn-section' }, 'Section'),
    section,
    h('label', { for: 'wn-case' }, 'Passage'),
    caseSel,
    languages,
  );
  const file = uploadControls((chosen) => {
    stop();
    go.disabled = !chosen || !available;
    if (chosen) {
      c = chosen;
      idle();
    } else out.replaceChildren(h('p', {}, 'Choose a passage for each language. No text has been sent.'));
  });
  const toggle = h(
    'button',
    {
      type: 'button',
      class: 'text',
      onclick: () => {
        stop();
        custom = !custom;
        file.reset();
        file.box.hidden = !custom;
        pickers.hidden = custom;
        toggle.textContent = custom ? 'Try with ours' : 'Use my PDFs';
        if (custom) {
          go.disabled = true;
          out.replaceChildren(
            h('h2', {}, 'Your leaflets'),
            h(
              'p',
              {},
              'The PDF files stay on this device. Check it now sends the selected passages, languages, section and page numbers to the server. AIML API receives excerpts. Use public documents only.',
            ),
          );
        } else {
          c = med.passages.find((p) => p.id === caseSel.value) ?? med.passages[0]!;
          fill();
        }
      },
    },
    'Use my PDFs',
  );
  const service = h('p', { class: 'small', role: 'status' });
  function fill() {
    medSel.value = med.id;
    section.replaceChildren(
      ...[...new Set(med.passages.map((p) => p.section))].sort().map((s) => h('option', { value: s }, s)),
    );
    section.value = c.section;
    caseSel.replaceChildren(
      ...med.passages
        .filter((p) => p.section === c.section)
        .map((p) => h('option', { value: p.id }, `Section ${p.section}: ${start(spokenFirst(p).text, 70)}`)),
    );
    caseSel.value = c.id;
    resetLanguages();
  }
  function idle() {
    stop();
    go.disabled = !available;
    if (!custom) {
      opts.onChange?.(med.id, c.id);
      document.title = 'Check ' + med.name + ' live | Wrong Note';
    }
    out.replaceChildren(
      h('p', { class: 'folio' }, 'Source excerpts'),
      h(
        'p',
        { class: 'lead' },
        custom
          ? 'Review the suggested matches. Check it now sends these excerpts and their section, language and page numbers to the server. AIML API reads the excerpts. Use public text only.'
          : med.name + ' · § ' + c.section + ' · ' + c.passages.length + ' languages',
      ),
      h('ul', { class: 'texts' }, ...texts()),
    );
    const b = saved();
    if (b) out.append(b);
  }
  async function run() {
    stop();
    const mine = (ctl = new AbortController()),
      t0 = performance.now();
    file.box.inert = true;
    go.textContent = 'Stop';
    languages.disabled = section.disabled = medSel.disabled = caseSel.disabled = true;
    const time = h('span', { class: 'num time' }, '0 s'),
      list = h('ul', { class: 'texts' }, ...texts()),
      log = h('ol', { class: 'log' });
    out.replaceChildren(h('p', { class: 'lead' }, 'Live check running. ', time), log, list);
    out.scrollIntoView({ block: 'nearest' });
    clock = window.setInterval(() => {
      time.textContent = `${Math.floor((performance.now() - t0) / 1000)} s`;
    }, 250);
    const say = (s: string) => {
      log.append(h('li', {}, s));
      status.textContent = s;
    };
    const mark = (l: Lang | undefined, s: string) => {
      const li = list.querySelector<HTMLElement>(`[data-lang="${l}"]`);
      if (li) {
        li.dataset.state = s;
        li.querySelector('.state')!.textContent = s;
      }
    };
    const step = (s: Step) => {
      if (s.step === 'reading') mark(s.lang, s.lang === spokenFirst(c).lang ? 'reading' : 'waiting');
      if (s.step === 'read') {
        if (s.lang === spokenFirst(c).lang) c.passages.forEach((p) => mark(p.lang, 'reading'));
        mark(s.lang, 'read');
        status.textContent = `${LANG[s.lang!]} read`;
      }
      if (s.step === 'vote') {
        const n = (s.detail as unknown[]).length;
        say(
          n
            ? `The languages voted. ${n} ${n === 1 ? 'value stands' : 'values stand'} out.`
            : 'No difference emerged from the values that could be compared.',
        );
        if ((s.detail as Judged[]).some((a) => a.kind !== 'self-reference'))
          say('A second model is checking alternative explanations.');
      }
      if (s.step === 'challenge')
        say(
          `${LANG[s.lang!]}: ${(s.detail as { explained: boolean }).explained ? 'alarm set aside by the second model' : 'difference retained for review'}.`,
        );
    };
    let origin = 'live',
      r: Result | null = null,
      secs = 0,
      wait = '';
    try {
      const res = await fetch('/api/check', {
        method: 'POST',
        signal: mine.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          custom
            ? { passages: c.passages, section: c.section }
            : {
                caseId: c.id,
                ...(full.passages.length === c.passages.length
                  ? {}
                  : { languages: c.passages.map((p) => p.lang) }),
              },
        ),
      });
      if (!res.ok)
        wait =
          ((await res.json().catch(() => ({}))) as { message?: string }).message ??
          'The live service did not answer.';
      else
        for await (const l of readLines(res)) {
          if (ctl !== mine) return;
          if (l.type === 'step') step(l.step);
          else {
            r = l.result;
            origin = l.checkedAt;
            if (l.calls)
              log.append(
                h(
                  'li',
                  {},
                  'Model tasks · ' +
                    l.calls.anchor +
                    ' anchor, ' +
                    l.calls.reader +
                    ' translation reads including any quote retries, ' +
                    l.calls.challenge +
                    ' challenges.',
                ),
              );
            secs = l.ms / 1000;
          }
        }
    } catch {
      if (mine.signal.aborted) return;
      r = null;
    }
    if (ctl !== mine) return;
    stop();
    if (wait)
      out.replaceChildren(
        h('section', { class: 'verdict' }, h('h2', { tabindex: -1 }, 'Not checked'), h('p', {}, wait)),
      );
    else
      out.replaceChildren(
        resultView(
          c,
          r ?? {
            id: c.id,
            status: 'failed',
            slots: [],
            readings: [],
            dropped: [],
            alarms: [],
            unclear: [],
            error: 'The live service stopped answering',
          },
          r && r.status !== 'failed'
            ? `Checked live just now in ${secs.toFixed(0)} seconds. Not checked by a person.`
            : 'Nothing was checked.',
          sources(),
          origin,
        ),
      );
    const s = (wait || !r || r.status === 'failed') && saved();
    if (s) out.append(s);
    if (r && r.status !== 'failed')
      out.append(h('details', { class: 'steps' }, h('summary', {}, 'The steps it took'), log, list));
    const title = out.querySelector('h2')!;
    status.textContent = title.textContent;
    title.focus({ preventScroll: true });
    title.scrollIntoView({ block: 'nearest' });
  }
  el.replaceChildren(
    h(
      'section',
      { class: 'wn-live' },
      h(
        'header',
        {},
        h(
          'nav',
          { 'aria-label': 'Other views' },
          h('button', { class: 'text', type: 'button', onclick: opts.onBack }, 'Back'),
          h('a', { href: '#/medicines' }, 'Paper hall'),
        ),
        h('h1', {}, 'Check it live'),
        toggle,
        pickers,
        file.box,
        service,
        go,
        soundButton(),
        h(
          'p',
          { class: 'small' },
          'AIML API reads the excerpts. Code compares values. A second model questions differences. Live results await human review.',
        ),
      ),
      out,
      status,
    ),
  );
  fill();
  void fetch('/api/check')
    .then((r) => r.json())
    .then((x) => {
      if (!x.live) {
        available = false;
        go.disabled = true;
        service.textContent = 'Live checking is off. You can still read saved results.';
      }
    })
    .catch(() => {
      service.textContent = 'Could not verify availability. You can still try.';
    });
  return {
    destroy() {
      file.reset();
      ctl?.abort();
      ctl = null;
      clearInterval(clock);
      el.replaceChildren();
    },
  };
}
