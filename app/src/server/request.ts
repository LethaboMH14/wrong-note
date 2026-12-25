/** Reads and checks the body of POST /api/check. Copies known fields only, so nothing else a visitor sends gets further. */
import type { Lang, Passage } from '../core/types.ts';
import type { ErrorCode } from './protocol.ts';

export const MAX_TEXT = 6000;
/** Five texts of 6,000 characters fit, even when every character is written as \uXXXX. */
const MAX_BODY = 200_000;
const LANGS: readonly Lang[] = ['en', 'de', 'es', 'fr', 'it', 'pl', 'pt'];

export class Refusal extends Error {
  status: number;
  code: ErrorCode;
  retryAfterMs?: number;
  constructor(status: number, code: ErrorCode, message: string, retryAfterMs?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}
const bad = (message: string) => new Refusal(400, 'bad-request', message);

async function readBody(request: Request): Promise<unknown> {
  const big = () =>
    new Refusal(
      413,
      'too-large',
      'That request is too large. Send one section, at most 6,000 characters for each language.',
    );
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw big();
  const reader = request.body?.getReader();
  if (!reader) throw bad('The request is empty.');
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw bad('The request did not arrive completely.');
    });
    if (done) break;
    // The header can be missing or wrong, so count what really arrives.
    if ((size += value.byteLength) > MAX_BODY) {
      void reader.cancel().catch(() => {});
      throw big();
    }
    parts.push(value);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
  } catch {
    throw bad('The request is not valid JSON.');
  }
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

function passage(x: unknown): Passage {
  if (!isObject(x)) throw bad('Each passage needs a language, its text and its page numbers.');
  const lang = LANGS.find((l) => l === x.lang);
  if (!lang)
    throw new Refusal(
      400,
      'unknown-language',
      'Each passage needs one of these languages: English, German, Spanish, French, Italian, Polish or Portuguese.',
    );
  if (typeof x.text !== 'string' || !x.text.trim()) throw bad('One of the passages has no text.');
  if (x.text.length > MAX_TEXT)
    throw new Refusal(
      413,
      'too-large',
      'One of the passages is longer than 6,000 characters. Choose a shorter section.',
    );
  if (!Array.isArray(x.pages) || x.pages.length > 500 || !x.pages.every((n) => Number.isInteger(n) && n > 0))
    throw bad('Each passage needs a list of page numbers. The list can be empty.');
  return { lang, text: x.text, pages: x.pages as number[] };
}

export type Checked = { caseId: string; languages?: Lang[] } | { passages: Passage[]; section: string };
export async function readRequest(request: Request): Promise<Checked> {
  const b = await readBody(request);
  if (!isObject(b) || (b.caseId === undefined) === (b.passages === undefined))
    throw bad('Send either a saved passage id or your own passages.');
  if (b.caseId !== undefined) {
    if (typeof b.caseId !== 'string' || !b.caseId || b.caseId.length > 200)
      throw bad('The saved passage id is not valid.');
    if (b.languages === undefined) return { caseId: b.caseId };
    const langs = b.languages;
    if (
      !Array.isArray(langs) ||
      langs.length < 2 ||
      langs.length > LANGS.length ||
      new Set(langs).size !== langs.length ||
      !langs.every((l) => LANGS.includes(l))
    )
      throw bad('Choose at least two different languages.');
    return { caseId: b.caseId, languages: langs as Lang[] };
  }
  if (!Array.isArray(b.passages) || b.passages.length < 2 || b.passages.length > 5)
    throw bad('Send the same section in two to five languages.');
  const passages = b.passages.map(passage);
  if (new Set(passages.map((p) => p.lang)).size !== passages.length)
    throw bad('The same language appears twice. Send each language once.');
  if (b.section !== undefined && (typeof b.section !== 'string' || !/^\d{1,2}(\.\d{1,2})?$/.test(b.section)))
    throw bad('The section must be a number such as 4.4.');
  return { passages, section: (b.section as string | undefined) ?? '' };
}
