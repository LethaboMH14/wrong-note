/** The live check: POST(Request) => Response. Works the same in the Vite dev server and as a Vercel Node function. */
import type { Ask, Case, Result, Step } from '../core/types.ts';
import { checkCase } from '../core/check.ts';
import { liveAsk } from '../core/model.ts';
import type { ApiError, CheckLine } from './protocol.ts';
import { storeFromEnv, visitorId, type Store } from './limits.ts';
import { readRequest, Refusal } from './request.ts';
import { loadCase as loadSaved } from './saved-cases.ts';

const VISITOR_LIMIT = 5,
  VISITOR_WINDOW = 10 * 60_000,
  DAY = 24 * 60 * 60_000;
export type Deps = {
  ask?: Ask;
  store: Store;
  now: () => number;
  loadCase: (id: string) => Promise<Case | undefined>;
  dailyLimit: number;
  deadlineMs: number;
};

const refuse = (r: Refusal): Response =>
  Response.json({ error: r.code, message: r.message } satisfies ApiError, {
    status: r.status,
    headers: {
      'Cache-Control': 'no-store',
      ...(r.retryAfterMs === undefined ? {} : { 'Retry-After': String(Math.ceil(r.retryAfterMs / 1000)) }),
    },
  });

/** Only sentences written in core/model.ts, reader.ts, challenger.ts or here may reach the visitor. Anything else could hold internals. */
const SAFE =
  /^The (AI service did not answer in time|AI service returned an error \(\d{3}\)|AI answer was cut off|AI returned an unreadable answer|AI left out one of the languages|check took too long and was stopped|live check is not set up on this server)$/;
const GENERAL = 'The AI service did not give a usable answer';

async function limit(d: Deps, headers: Headers): Promise<void> {
  const now = d.now();
  // The visitor's own limit comes first, so one blocked visitor cannot use up the day for everyone.
  const mine = await d.store.take(
    'wrong-note:visitor:' + visitorId(headers, d.store.salt),
    VISITOR_LIMIT,
    VISITOR_WINDOW,
    now,
  );
  if (!mine.ok) {
    const m = Math.ceil(mine.retryAfterMs / 60_000);
    throw new Refusal(
      429,
      'visitor-limit',
      `You have started five live checks in ten minutes. Try again in ${m} minute${m === 1 ? '' : 's'}.`,
      mine.retryAfterMs,
    );
  }
  const all = await d.store.take('wrong-note:everyone', d.dailyLimit, DAY, now);
  if (!all.ok)
    throw new Refusal(
      429,
      'daily-limit',
      'The live check has reached its daily limit for everyone. The saved results still work.',
      all.retryAfterMs,
    );
}

function stream(c: Case, d: Deps, request: Request): Response {
  const stop = new AbortController(),
    started = d.now(),
    encoder = new TextEncoder();
  const leave = () => stop.abort(new Error('The visitor left'));
  if (request.signal.aborted) leave();
  else request.signal.addEventListener('abort', leave, { once: true });
  const timer = setTimeout(() => stop.abort(new Error('The check took too long and was stopped')), d.deadlineMs);
  const stopped = new Promise<never>((_, no) =>
    stop.signal.addEventListener('abort', () => no(stop.signal.reason), { once: true }),
  );
  stopped.catch(() => {});
  const key = process.env.LIVE_CHECK === 'off' ? '' : process.env.AIML_API_KEY?.trim();
  const ask: Ask =
    d.ask ??
    (key
      ? liveAsk(key, undefined, undefined, stop.signal)
      : async () => {
          throw new Error('The live check is not set up on this server');
        });
  // Stops waiting at once and starts no new calls. The signal above cancels a call that is already running.
  const calls = { anchor: 0, reader: 0, challenge: 0 };
  const guarded: Ask = async (o) => {
    stop.signal.throwIfAborted();
    if (o.name === 'anchor' || o.name === 'reader' || o.name === 'challenge') calls[o.name]++;
    return Promise.race([ask(o), stopped]);
  };

  let open = true;
  const body = new ReadableStream<Uint8Array>({
    start(out) {
      const send = (l: CheckLine) => {
        if (open) out.enqueue(encoder.encode(JSON.stringify(l) + '\n'));
      };
      const step = (s: Step) => {
        if (s.step !== 'done') send({ type: 'step', step: s });
      }; // sent below, with the cleaned result
      void checkCase(c, guarded, step, true)
        .catch(
          (): Result => ({
            id: c.id,
            status: 'failed',
            slots: [],
            readings: [],
            dropped: [],
            alarms: [],
            unclear: [],
            error: GENERAL,
          }),
        )
        .then((raw) => {
          const r = raw,
            result = r.status === 'failed' ? { ...r, error: SAFE.test(r.error ?? '') ? r.error! : GENERAL } : r,
            end = d.now();
          send({ type: 'step', step: { step: 'done', detail: result.status } });
          send({
            type: 'result',
            calls,
            result,
            ms: end - started,
            checkedAt: new Date(end).toISOString(),
            checkedByPerson: false,
          });
        })
        .finally(() => {
          clearTimeout(timer);
          request.signal.removeEventListener('abort', leave);
          if (open) {
            open = false;
            out.close();
          }
        });
    },
    cancel() {
      open = false;
      leave();
    },
  });
  return new Response(body, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/**
 * GET: is the live check switched on here? Makes no AI call and says nothing about the key.
 * "On" means a key is set and nobody switched it off with LIVE_CHECK=off. It does not promise that the AI service will answer.
 */
export const status = (): Response =>
  Response.json(
    { live: Boolean(process.env.AIML_API_KEY?.trim()) && process.env.LIVE_CHECK !== 'off' },
    { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
  );

export function createCheck(over: Partial<Deps> = {}): (request: Request) => Promise<Response> {
  const daily = Number(process.env.CHECK_DAILY_LIMIT);
  const d: Deps = {
    store: over.store ?? storeFromEnv(process.env),
    now: Date.now,
    loadCase: (id) => loadSaved(id),
    dailyLimit: Number.isInteger(daily) && daily > 0 ? daily : 200,
    deadlineMs: 110_000,
    ...over,
  };
  return async (request) => {
    try {
      const b = await readRequest(request);
      let c =
        'caseId' in b
          ? await d.loadCase(b.caseId)
          : { id: 'your-leaflets', medicine: '', section: b.section, passages: b.passages };
      if (!c) throw new Refusal(400, 'unknown-case', 'We have no saved passage with that id.');
      if ('languages' in b && b.languages) {
        c = { ...c, passages: c.passages.filter((p) => b.languages!.includes(p.lang)) };
        if (c.passages.length !== b.languages.length)
          throw new Refusal(400, 'bad-request', 'The chosen languages are unavailable.');
      }
      await limit(d, request.headers); // before any AI call
      return stream(c, d, request);
    } catch (e) {
      // If the counter or the saved file does not work, refuse. An uncounted check could drain the AI credit.
      return refuse(
        e instanceof Refusal
          ? e
          : new Refusal(
              503,
              'unavailable',
              'The live check is not available right now. The saved results still work.',
            ),
      );
    }
  };
}
