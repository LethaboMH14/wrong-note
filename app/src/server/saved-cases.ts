/** Finds one saved passage by its id. Reads only passages, never saved results, so a saved result cannot pass as live. */
import { readFile } from 'node:fs/promises';
import type { Case } from '../core/types.ts';
import type { SavedData } from '../core/saved.ts';

export type Disk = { readText: (u: URL) => Promise<string>; real: URL; sample: URL; production: boolean };
// vercel.json copies medicines.json into the deployed function at the same place relative to this file.
const disk = (): Disk => ({ readText: u => readFile(u, 'utf8'), real: new URL('../../public/data/medicines.json', import.meta.url), sample: new URL('../../public/data/medicines.sample.json', import.meta.url),
  production: process.env.NODE_ENV === 'production' || !!process.env.VERCEL });

export async function loadCase(id: string, d: Disk = disk()): Promise<Case | undefined> {
  const text = await d.readText(d.real).catch((e: unknown) => {
    if (d.production || (e as { code?: string } | null)?.code !== 'ENOENT') throw e;
    return d.readText(d.sample);
  });
  const c = (JSON.parse(text) as SavedData).medicines.flatMap(m => m.passages).find(x => x.id === id);
  return c && { id: c.id, medicine: c.medicine, section: c.section, passages: c.passages.map(p => ({ lang: p.lang, text: p.text, pages: p.pages })) };
}
