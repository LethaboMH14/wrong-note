/// <reference types="vite/client"/>
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Lang, Passage } from '../core/types.ts';
GlobalWorkerOptions.workerSrc = worker;
const titles: Record<Lang, RegExp> = {
  en: /NAME OF THE MEDICINAL PRODUCT/i,
  es: /NOMBRE DEL MEDICAMENTO/i,
  fr: /DÉNOMINATION DU MÉDICAMENT/i,
  it: /DENOMINAZIONE DEL MEDICINALE/i,
  pl: /NAZWA PRODUKTU LECZNICZEGO/i,
  de: /BEZEICHNUNG DES ARZNEIMITTELS/i,
  pt: /NOME DO MEDICAMENTO/i,
};
export type Leaflet = { name: string; lang: Lang; sections: Map<string, Passage[]> };
export async function parsePdf(file: File, signal: AbortSignal, onPage?: (n: number) => void): Promise<Leaflet> {
  if (file.size > 20 * 1024 * 1024) throw Error('Each PDF must be 20 MB or smaller.');
  if (!(await file.slice(0, 1024).text()).includes('%PDF-')) throw Error('Choose text PDFs only.');
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    useSystemFonts: true,
    stopAtErrors: true,
  });
  const cancel = () => void task.destroy();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 60); i++) {
      signal.throwIfAborted();
      onPage?.(i);
      const page = await pdf.getPage(i),
        content = await page.getTextContent();
      let text = '',
        y = NaN;
      for (const item of content.items)
        if ('str' in item) {
          const top = Number(item.transform[5]);
          if (item.str.trim() && Math.abs(y - top) > 4) text += '\n';
          text += item.str;
          if (item.hasEOL) text += '\n';
          y = top;
        }
      pages.push(text.replace(/[ \t]+/g, ' ').trim());
      page.cleanup();
      if (!pages.join('').trim() && i === 3) throw Error('No readable text. Scanned pages need a text PDF.');
      if (/^\s*6\.1\s+\p{Lu}/mu.test(text)) break;
    }
    const first = pages.slice(0, 5).join(' ').replace(/\s+/g, ' ');
    const lang = (Object.keys(titles) as Lang[]).find((l) => titles[l].test(first));
    if (!lang)
      throw Error(
        'No supported EU product name heading. Use an unlocked text PDF in one of the seven listed languages.',
      );
    const name = first
      .split(titles[lang])[1]
      ?.trim()
      .match(/^[\p{L}\d-]+/u)?.[0];
    if (!name) throw Error('Could not read the medicine name.');
    const sections = new Map<string, Passage[]>();
    let key = '',
      done = false;
    pages.forEach((text, i) => {
      const parts = text.split(/^\s*([456]\.\d)\.?\s+(?=\p{Lu})/gmu);
      for (let j = 0; j < parts.length && !done; j += 2) {
        if (j) {
          const k = parts[j - 1]!;
          if (k.startsWith('6.') || sections.has(k)) {
            done = true;
            break;
          }
          key = k;
          sections.set(key, []);
        }
        if (!key) continue;
        const flat = parts[j]!.replace(/^\s*\d{1,3}\s*\n/, '')
          .replace(/\s+/g, ' ')
          .trim();
        for (const sentence of flat.split(/(?<=[.!?])\s+(?=\p{Lu})/u)) {
          if (sentence.length >= 12 && sentence.length <= 1000 && /\d/.test(sentence))
            sections.get(key)!.push({ text: sentence, pages: [i + 1], lang });
        }
      }
    });
    return { name, lang, sections };
  } catch (e) {
    if (e instanceof Error && e.name === 'PasswordException')
      throw Error('This PDF is locked. Choose an unlocked copy.');
    if (e instanceof Error && e.name === 'Error') throw e;
    throw Error('Could not read this PDF. Try an unlocked text copy.');
  } finally {
    signal.removeEventListener('abort', cancel);
    await task.destroy().catch(() => {});
  }
}
