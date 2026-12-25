import type { Case, Passage } from '../core/types.ts';
import type { Leaflet } from './leaflet.ts';
import { LANG } from './words.ts';
import { h } from './element.ts';

const values = (p: Passage) => new Set(p.text.match(/\d+(?:[.,]\d+)?/g)?.map((t) => t.replace(',', '.')));
function closest(a: Passage, choices: Passage[], index: number, count: number) {
  const left = values(a);
  const scores = choices.map((p, i) => {
    const right = values(p);
    const common = [...left].filter((x) => right.has(x)).length;
    return common
      ? (common * 2) / (left.size + right.size) - 0.12 * Math.abs(i / choices.length - index / count)
      : -1;
  });
  const best = Math.max(...scores);
  return best >= 0.25 ? scores.indexOf(best) : -1;
}
export function uploadControls(onChange: (c: Case | null) => void) {
  const input = h('input', { type: 'file', id: 'pdfs', multiple: true, accept: '.pdf,application/pdf' });
  const status = h('p', { role: 'status' }),
    options = h('div', { class: 'choices' });
  const box = h(
    'div',
    { class: 'uploads', hidden: true },
    h('label', { for: 'pdfs' }, 'Choose or drop 2–5 EU product PDFs'),
    input,
    h(
      'p',
      { class: 'small' },
      'One medicine, different languages. English, Spanish, French, Italian, German, Polish or Portuguese. Text PDFs up to 20 MB each.',
    ),
    status,
    options,
  );
  const urls = new Map<string, string>(),
    filesList = h('ul', { class: 'files' });
  box.append(filesList);
  let job: AbortController | undefined;
  function reset() {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
    filesList.replaceChildren();
    job?.abort();
    job = undefined;
    options.replaceChildren();
    status.textContent = '';
    input.value = '';
  }
  async function load(files: File[]) {
    reset();
    onChange(null);
    const mine = (job = new AbortController());
    try {
      if (files.length < 2 || files.length > 5) throw Error('Choose two to five PDFs together.');
      const docs: Leaflet[] = [];
      const items = files.map((f) => h('li', {}, f.name + ' · Waiting'));
      filesList.append(...items);
      status.textContent = 'Opening PDF reader…';
      const { parsePdf } = await import('./leaflet.ts');
      for (const f of files) {
        if (mine.signal.aborted) return;
        status.textContent = 'Reading PDF ' + (docs.length + 1) + ' of ' + files.length + ' on your device…';
        const item = items[docs.length]!;
        item.textContent = f.name + ' · Opening';
        const d = await parsePdf(f, mine.signal, (n) => {
          item.textContent = f.name + ' · Reading page ' + n;
        });
        if (mine.signal.aborted) return;
        if (docs.some((p) => p.lang === d.lang))
          throw Error('Two PDFs use the same language. Choose different languages.');
        if (docs.some((p) => p.name.toLowerCase() !== d.name.toLowerCase()))
          throw Error('The medicine names differ. Choose the same medicine.');
        urls.set(d.lang, URL.createObjectURL(f));
        item.textContent = f.name + ' · ' + LANG[d.lang] + ' · Text extracted';
        docs.push(d);
      }
      if (mine.signal.aborted) return;
      const first = docs[0]!,
        shared = [...first.sections.keys()].filter((k) => docs.every((d) => d.sections.get(k)?.length));
      if (!shared.length)
        throw Error('No shared sections with numbers found in sections 4 and 5. Check the PDF layout.');
      status.textContent =
        first.name +
        ' · Verify the product, strength and wording. This reads the first set of sections 4 and 5 within 60 pages. Tables and scans are unreliable.';
      const section = h(
        'select',
        { id: 'section' },
        ...shared.map((s) => h('option', { value: s }, 'Section ' + s)),
      );
      const picker = h('div');
      options.append(h('label', { for: 'section' }, 'Common section'), section, picker);
      function choose() {
        const lists = docs.map((d) => d.sections.get(section.value)!);
        const menus = docs.map((d, i) =>
          h(
            'select',
            { id: 'excerpt-' + d.lang },
            h('option', { value: '' }, 'No close match. Choose the same passage.'),
            ...lists[i]!.map((p, j) => h('option', { value: j }, 'p. ' + p.pages[0] + ' · ' + p.text)),
          ),
        );
        picker.replaceChildren(
          ...menus.flatMap((s, i) => [h('label', { for: s.id }, LANG[docs[i]!.lang] + ' passage'), s]),
        );
        function update(auto: boolean) {
          const pos = menus[0]!.selectedIndex - 1,
            a = lists[0]![pos];
          if (auto && a)
            menus
              .slice(1)
              .forEach((s, i) => (s.selectedIndex = closest(a, lists[i + 1]!, pos, lists[0]!.length) + 1));
          const passages = menus.flatMap((s, i) => lists[i]![s.selectedIndex - 1] ?? []);
          onChange(
            passages.length === docs.length
              ? { id: 'your-leaflets', medicine: first.name, section: section.value, passages }
              : null,
          );
        }
        menus.forEach((s, i) => (s.onchange = () => update(i === 0)));
        menus[0]!.selectedIndex = 1;
        update(true);
      }
      section.onchange = choose;
      choose();
    } catch (e) {
      if (mine.signal.aborted) return;
      for (const item of filesList.querySelectorAll('li'))
        if (!item.textContent?.endsWith('Text extracted'))
          item.textContent =
            item.textContent?.replace(/ · (Waiting|Opening|Reading page \d+)$/, ' · Stopped') ?? 'Stopped';
      status.textContent =
        (e instanceof Error ? e.message : 'Unable to read the PDFs.') + ' Choose the files again.';
    }
  }
  input.onchange = () => void load(Array.from(input.files ?? []));
  box.ondragover = (e) => e.preventDefault();
  box.ondrop = (e) => {
    e.preventDefault();
    void load(Array.from(e.dataTransfer?.files ?? []));
  };
  return { box, reset, pdf: (lang: string) => urls.get(lang) };
}
