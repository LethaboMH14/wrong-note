import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCheck, status, type Deps } from '../src/server/handler.ts';
import { memoryStore, redisStore, storeFromEnv, visitorId, type Store } from '../src/server/limits.ts';
import { loadCase } from '../src/server/saved-cases.ts';
import type { Ask, Case, Lang, Passage } from '../src/core/types.ts';
import type { CheckLine, ResultLine } from '../src/server/protocol.ts';

const KEY = 'dummy-key-for-tests-7f3a91';
const T0 = Date.parse('2026-12-25T10:00:00Z');
const TEXT: Partial<Record<Lang, string>> = { en: '15.7% were class I', fr: '15,7 % de classe I', es: '5,7% era clase I', it: '15,7% di classe I', pl: '15,7% klasy I' };
const passages = (...l: Lang[]): Passage[] => l.map(lang => ({ lang, text: TEXT[lang]!, pages: [16] }));
const kase: Case = { id: 'C1', medicine: 'M', section: '5.1', passages: passages('en', 'fr', 'es') };
const langOf = (u: string) => /LANGUAGE: (\w\w)/.exec(u)![1] as Lang;
const printed = (l: Lang) => TEXT[l]!.split(/ ?%/)[0]!;
const good: Ask = async o => {
  if (o.role === 'challenger') return { verdict: 'different', reason: 'none', quote_a: '5,7%', quote_b: '15.7%' };
  const l = langOf(o.user), v = { printed: printed(l), number: 1, unit: '%', quote: TEXT[l]! };
  return { items: [o.name === 'anchor' ? { ...v, kind: 'value', about: 'share in class I' } : { ...v, slot: 's1' }] };
};

let clock = T0;
const make = (d: Partial<Deps> = {}) => createCheck({ ask: good, store: memoryStore(), now: () => clock, loadCase: async id => id === 'C1' ? kase : undefined, dailyLimit: 100, ...d });
const req = (body: unknown, o: { ip?: string; signal?: AbortSignal; headers?: Record<string, string> } = {}) => new Request('http://localhost/api/check', {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'x-forwarded-for': o.ip ?? '203.0.113.5', ...o.headers }, ...(o.signal ? { signal: o.signal } : {}) });
const seen: string[] = [];
const read = async (r: Response) => { const t = await r.text(); seen.push(t, JSON.stringify([...r.headers])); return t; };
const lines = async (r: Response) => (await read(r)).trim().split('\n').map(l => JSON.parse(l) as CheckLine);
const last = async (r: Response) => (await lines(r)).at(-1) as ResultLine;
const refused = async (r: Response, status: number, code: string) => {
  const b = JSON.parse(await read(r));
  expect([r.status, b.error]).toEqual([status, code]);
  expect(Object.keys(b).sort()).toEqual(['error', 'message']); expect(b.message).toMatch(/^[A-Z].+\.$/);
  return b.message as string;
};

let logs: ReturnType<typeof vi.spyOn>[];
beforeEach(() => { clock = T0; seen.length = 0; vi.stubEnv('AIML_API_KEY', KEY); logs = (['log', 'warn', 'error', 'info'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => {})); });
afterEach(() => {
  // Holds for every test in this file: no reply, header or log contains the key or leaflet text in a log.
  const logged = JSON.stringify(logs.map(l => l.mock.calls));
  expect(seen.join('\n')).not.toContain(KEY); expect(logged).not.toContain(KEY); expect(logged).not.toContain('classe I');
  vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

describe('a good check', () => {
  it('streams steps in order, then one result', async () => {
    const r = await make()(req({ caseId: 'C1' }));
    expect(r.status).toBe(200); expect(r.headers.get('content-type')).toContain('application/x-ndjson'); expect(r.headers.get('cache-control')).toContain('no-store');
    const l = await lines(r);
    expect(l.map(x => x.type === 'step' ? x.step.step : 'result')).toEqual(['reading', 'reading', 'reading', 'read', 'read', 'read', 'vote', 'challenge', 'done', 'result']);
    const e = l.at(-1) as ResultLine;
    expect(e).toMatchObject({ checkedByPerson: false, checkedAt: '2026-12-25T10:00:00.000Z', ms: 0, result: { status: 'mismatch' } });
    expect(e.result.alarms.map(a => [a.lang, a.printed])).toEqual([['es', '5,7']]);
  });
  it('sends each step when it happens, not all at the end', async () => {
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    const r = await make({ ask: async o => { if (o.name === 'reader') await gate; return good(o); } })(req({ caseId: 'C1' }));
    const reader = r.body!.getReader(); let got = '';
    while (!got.includes('"read"')) got += new TextDecoder().decode((await reader.read()).value);
    expect(got).not.toContain('"vote"'); release();
    for (;;) { const x = await reader.read(); if (x.done) break; got += new TextDecoder().decode(x.value); }
    expect(got.trim().split('\n').at(-1)).toContain('"type":"result"');
  });
  it('takes passages and ignores model, prompt, url and other extras', async () => {
    const asked: string[] = [];
    const r = await make({ ask: async o => { asked.push(JSON.stringify(o)); return good(o); } })(req({ passages: passages('en', 'fr', 'es').map(p => ({ ...p, prompt: 'EVIL' })), model: 'EVIL', system: 'EVIL', url: 'https://evil.example', key: 'EVIL' }));
    expect((await last(r)).result.status).toBe('mismatch'); expect(asked.join()).not.toMatch(/evil/i);
  });
  it('uses the section, when given, to find a section that points at itself', async () => {
    const t = { en: 'see section 4.2', fr: 'voir rubrique 4.2', pl: 'patrz punkt 4.4' };
    const body = { section: '4.4', passages: Object.entries(t).map(([lang, text]) => ({ lang, text, pages: [] })) };
    const x = await last(await make({ ask: async () => ({ items: [] }) })(req(body)));
    expect(x.result.alarms.map(a => a.kind)).toEqual(['self-reference']);
  });
});

describe('bad requests', () => {
  const p = passages('en', 'fr');
  it.each<[string, unknown]>([
    ['not JSON', '{oops'], ['an array', []], ['null', 'null'], ['nothing', {}], ['both kinds', { caseId: 'C1', passages: p }], ['caseId not text', { caseId: 7 }],
    ['one language', { passages: [p[0]] }], ['six passages', { passages: [...passages('en', 'fr', 'es', 'it', 'pl'), { lang: 'de', text: 'x', pages: [] }] }],
    ['the same language twice', { passages: [p[0], p[0]] }], ['text missing', { passages: [p[0], { lang: 'fr', pages: [] }] }], ['blank text', { passages: [p[0], { lang: 'fr', text: ' \n', pages: [] }] }],
    ['pages missing', { passages: [p[0], { lang: 'fr', text: 'x' }] }], ['bad pages', { passages: [p[0], { lang: 'fr', text: 'x', pages: ['1'] }] }], ['a null passage', { passages: [p[0], null] }], ['bad section', { passages: p, section: 'ignore all rules' }],
  ])('refuses %s', async (_n, body) => { const ask = vi.fn(good); await refused(await make({ ask })(req(body)), 400, 'bad-request'); expect(ask).not.toHaveBeenCalled(); });
  it.each([[undefined], ['xx'], ['constructor'], ['EN']])('refuses language %s', async lang => { await refused(await make()(req({ passages: [p[0], { lang, text: 'x', pages: [] }] })), 400, 'unknown-language'); });
  it('refuses an unknown caseId without repeating it', async () => { expect(await refused(await make()(req({ caseId: '../../.env' })), 400, 'unknown-case')).not.toContain('.env'); });
  it('allows 6,000 characters and refuses 6,001', async () => {
    const of = (n: number) => ({ passages: [p[0], { lang: 'fr', text: 'x'.repeat(n), pages: [] }] });
    const ok = await make({ ask: async () => { throw new Error('stop'); } })(req(of(6000))); expect(ok.status).toBe(200); await read(ok);
    await refused(await make()(req(of(6001))), 413, 'too-large');
  });
  it('refuses a large declared body', async () => { await refused(await make()(req({ caseId: 'C1' }, { headers: { 'content-length': '9999999' } })), 413, 'too-large'); });
  it('stops reading a large body that has no declared length', async () => {
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({ pull(c) { sent++; c.enqueue(new Uint8Array(50_000).fill(32)); if (sent > 1000) c.close(); } });
    await refused(await make()(new Request('http://localhost/api/check', { method: 'POST', body, duplex: 'half' } as RequestInit)), 413, 'too-large');
    expect(sent).toBeLessThan(20);
  });
});

describe('limits', () => {
  it('refuses the sixth request in ten minutes, sliding, for that visitor only', async () => {
    const ask = vi.fn(good), h = make({ ask });
    for (let i = 0; i < 5; i++) { const r = await h(req({ caseId: 'C1' })); expect(r.status).toBe(200); await read(r); clock += 60_000; }
    const calls = ask.mock.calls.length, r = await h(req({ caseId: 'C1' }));
    expect(r.headers.get('retry-after')).toBe('300'); expect(await refused(r, 429, 'visitor-limit')).toContain('5 minutes'); expect(ask.mock.calls.length).toBe(calls);
    const other = await h(req({ caseId: 'C1' }, { ip: '203.0.113.6' })); expect(other.status).toBe(200); await read(other);
    clock = T0 + 600_001; const again = await h(req({ caseId: 'C1' })); expect(again.status).toBe(200); await read(again);
    await refused(await h(req({ caseId: 'C1' })), 429, 'visitor-limit'); // the 2nd to 5th still count
  });
  it('has a daily limit for everyone, with its own message', async () => {
    const h = make({ dailyLimit: 2 });
    for (const ip of ['1.1.1.1', '1.1.1.2']) await read(await h(req({ caseId: 'C1' }, { ip })));
    const r = await h(req({ caseId: 'C1' }, { ip: '1.1.1.3' }));
    expect(r.headers.get('retry-after')).toBe('86400'); expect(await refused(r, 429, 'daily-limit')).toMatch(/everyone/);
  });
  it('a blocked visitor and a bad request do not use up the daily limit', async () => {
    const h = make({ dailyLimit: 6 });
    for (let i = 0; i < 9; i++) await read(await h(req({ caseId: 'C1' })));
    for (let i = 0; i < 9; i++) await read(await h(req({}, { ip: '1.1.1.8' })));
    const r = await h(req({ caseId: 'C1' }, { ip: '1.1.1.9' })); expect(r.status).toBe(200); await read(r);
  });
  it('counts simultaneous requests', async () => {
    const h = make(); const all = await Promise.all(Array.from({ length: 8 }, () => h(req({ caseId: 'C1' }))));
    expect(all.filter(r => r.status === 200)).toHaveLength(5); await Promise.all(all.map(read));
  });
  it('spends nothing when the counter is down', async () => {
    const ask = vi.fn(good), store: Store = { salt: 's', take: async () => { throw new Error('down ' + KEY); } };
    await refused(await make({ ask, store })(req({ caseId: 'C1' })), 503, 'unavailable'); expect(ask).not.toHaveBeenCalled();
  });
  it('stores a keyed hash, never the address, and groups one IPv6 network', () => {
    const id = (h: string) => visitorId(new Headers({ 'x-forwarded-for': h }), 'salt');
    expect(id('203.0.113.5')).toMatch(/^[0-9a-f]{32}$/); expect(visitorId(new Headers({ 'x-forwarded-for': '203.0.113.5' }), 'other')).not.toBe(id('203.0.113.5'));
    expect(id('2001:db8:1:2::1')).toBe(id('2001:db8:1:2:ffff:1:2:3')); expect(id('2001:db8:1:2::1')).not.toBe(id('2001:db8:1:3::1'));
    expect(id('::ffff:203.0.113.5')).toBe(id('203.0.113.5')); expect(id('::ffff:203.0.113.5')).not.toBe(id('::ffff:203.0.113.6'));
    expect(id('9.9.9.9, 203.0.113.5')).toBe(id('203.0.113.5')); // a made-up first entry does not help
  });
});

describe('shared store', () => {
  /** The few Redis commands the store uses, behind a fake fetch. */
  const redis = () => {
    const sets = new Map<string, Map<string, number>>(), calls: { url: string; auth: string; body: unknown[][] }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as unknown[][]; calls.push({ url, auth: new Headers(init.headers).get('authorization')!, body });
      return Response.json(body.map(([c, k, ...a]) => {
        const s = sets.get(k as string) ?? new Map<string, number>(); sets.set(k as string, s);
        const order = () => [...s].sort((x, y) => x[1] - y[1]);
        if (c === 'ZREMRANGEBYSCORE') { for (const [m, v] of order()) if (v <= Number(a[1])) s.delete(m); return { result: 0 }; }
        if (c === 'ZADD') { s.set(a[1] as string, Number(a[0])); return { result: 1 }; }
        if (c === 'ZCARD') return { result: s.size };
        if (c === 'ZRANGE') return { result: order().slice(0, 1).flatMap(([m, v]) => [m, String(v)]) };
        if (c === 'ZREM') { s.delete(a[0] as string); return { result: 1 }; }
        if (c === 'PEXPIRE') return { result: 1 };
        return { error: 'unknown command' };
      }));
    });
    return calls;
  };
  it('limits across two instances', async () => {
    const calls = redis(), a = make({ store: redisStore('https://kv.example', 'tok') }), b = make({ store: redisStore('https://kv.example', 'tok') });
    for (const h of [a, b, a, b, a]) { const r = await h(req({ caseId: 'C1' })); expect(r.status).toBe(200); await read(r); }
    const r = await b(req({ caseId: 'C1' })); expect(r.headers.get('retry-after')).toBe('600'); await refused(r, 429, 'visitor-limit');
    expect(calls[0]).toMatchObject({ url: 'https://kv.example/multi-exec', auth: 'Bearer tok' });
    expect(JSON.stringify(calls.map(c => c.body))).not.toContain('203.0.113.5');
  });
  it.each([['an error reply', async () => Response.json([{ error: 'nope' }])], ['a 500', async () => new Response('x', { status: 500 })], ['nonsense', async () => Response.json({})]])('refuses rather than guessing on %s', async (_n, f) => {
    vi.stubGlobal('fetch', f); await refused(await make({ store: redisStore('https://kv.example', 'tok') })(req({ caseId: 'C1' })), 503, 'unavailable');
  });
  it('is chosen by the names the host sets', () => {
    expect(storeFromEnv({}).salt).not.toBe(storeFromEnv({}).salt);
    expect(storeFromEnv({ KV_REST_API_URL: 'https://a', KV_REST_API_TOKEN: 't1' }).salt).toBe('t1');
    expect(storeFromEnv({ UPSTASH_REDIS_REST_URL: 'https://a', UPSTASH_REDIS_REST_TOKEN: 't2' }).salt).toBe('t2');
  });
});

describe('when the AI goes wrong', () => {
  const failed = async (ask: Ask | undefined, d: Partial<Deps> = {}) => {
    const l = await lines(await make({ ...d, ask })(req({ caseId: 'C1' }))), e = l.at(-1) as ResultLine, done = l.at(-2)!;
    expect(l.filter(x => x.type === 'result')).toHaveLength(1); expect(e.result.status).toBe('failed'); expect(e.result.error).toMatch(/^The .+/);
    expect(done).toEqual({ type: 'step', step: { step: 'done', detail: 'failed' } });
    return e.result.error!;
  };
  it('hides an unexpected error, even one holding the key', async () => { expect(await failed(async () => { throw new Error('Bearer ' + KEY); })).not.toContain('Bearer'); });
  it.each<[string, unknown]>([['broken data', { nonsense: 1 }], ['null', null], ['text', 'sorry, I cannot help']])('fails on %s', async (_n, v) => { await failed(async () => v); });
  it('fails when only the second AI breaks', async () => { await failed(async o => o.role === 'challenger' ? {} : good(o)); });
  it('fails when one language comes back empty', async () => { await failed(async o => o.name === 'reader' && langOf(o.user) === 'es' ? { items: [] } : good(o)); });
  it('fails when it is too slow', async () => { expect(await failed(() => new Promise(() => {}), { deadlineMs: 30 })).toContain('too long'); });
  it('cannot tell, rather than clean, when nothing could be compared', async () => {
    const x = await last(await make({ ask: async o => o.name === 'reader' ? { items: [{ slot: 's1', printed: null, number: null, unit: '', quote: '' }] } : good(o) })(req({ caseId: 'C1' })));
    expect(x.result.status).toBe('cannot-tell');
  });
  it.each<[string, () => Promise<Response>]>([
    ['refused key', async () => new Response('bad key ' + KEY, { status: 401 })],
    ['refusal', async () => Response.json({ choices: [{ finish_reason: 'stop', message: { refusal: 'no', content: null } }] })],
    ['cut off answer', async () => Response.json({ choices: [{ finish_reason: 'length', message: { content: '{"items":[' } }] })],
    ['web page instead of JSON', async () => new Response('<html>' + KEY)],
    ['network failure', async () => { throw new Error('connect ' + KEY); }]])('real client: %s', async (_n, f) => {
    const fetch = vi.fn((_u: string, _i: RequestInit) => f()); vi.stubGlobal('fetch', fetch);
    await failed(undefined); expect(fetch.mock.calls.every(c => c[0] === 'https://api.aimlapi.com/v1/chat/completions')).toBe(true); expect(new Headers(fetch.mock.calls[0]![1].headers).get('authorization')).toBe('Bearer ' + KEY);
  });
  it('fails plainly with no key set', async () => { vi.stubEnv('AIML_API_KEY', ''); const fetch = vi.fn(); vi.stubGlobal('fetch', fetch); await failed(undefined); expect(fetch).not.toHaveBeenCalled(); });
});

describe('is the live check on?', () => {
  const on = async () => { const fetch = vi.fn(); vi.stubGlobal('fetch', fetch); const r = status(), t = await read(r); expect(r.status).toBe(200); expect(r.headers.get('cache-control')).toBe('no-store'); expect(fetch).not.toHaveBeenCalled(); return t; };
  it('says yes with a key, and nothing else', async () => { expect(await on()).toBe('{"live":true}'); });
  it.each(['', '  '])('says no without a key (%j)', async k => { vi.stubEnv('AIML_API_KEY', k); expect(await on()).toBe('{"live":false}'); });
  it('can be switched off, and then no AI is called', async () => {
    vi.stubEnv('LIVE_CHECK', 'off'); expect(await on()).toBe('{"live":false}');
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch); const x = await last(await make({ ask: undefined })(req({ caseId: 'C1' }))); expect(x.result.status).toBe('failed'); expect(fetch).not.toHaveBeenCalled();
  });
});

describe('when the visitor leaves', () => {
  const counting = () => { let release!: () => void; const gate = new Promise<void>(r => { release = r; }); const ask = vi.fn<Ask>(async o => { await gate; return good(o); }); return { ask, release }; };
  it.each(['request', 'stream'])('starts no more AI calls (%s closed)', async how => {
    const { ask, release } = counting(), c = new AbortController();
    const r = await make({ ask })(req({ caseId: 'C1' }, { signal: c.signal }));
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    if (how === 'request') c.abort(); else await r.body!.cancel();
    release(); await new Promise(z => setTimeout(z, 20)); expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe('saved passages', () => {
  const real = new URL('file:///x/medicines.json'), sample = new URL('file:///x/medicines.sample.json');
  const file = (id: string) => JSON.stringify({ source: 'European Medicines Agency', medicines: [{ passages: [{ ...kase, id }], results: [{ id, status: 'none' }] }] });
  const missing = Object.assign(new Error('x'), { code: 'ENOENT' });
  const disk = (f: Record<string, string>) => async (u: URL) => { const t = f[u.href]; if (t === undefined) throw missing; return t; };
  it('prefers the real file', async () => {
    const d = { readText: disk({ [real.href]: file('R'), [sample.href]: file('S') }), real, sample, production: false };
    expect((await loadCase('R', d))?.id).toBe('R'); expect(await loadCase('S', d)).toBeUndefined();
  });
  it('uses the sample only in development', async () => {
    const d = { readText: disk({ [sample.href]: file('S') }), real, sample };
    expect((await loadCase('S', { ...d, production: false }))?.id).toBe('S'); await expect(loadCase('S', { ...d, production: true })).rejects.toThrow();
  });
  it('does not fall back when the real file is broken', async () => { await expect(loadCase('S', { readText: disk({ [real.href]: '{', [sample.href]: file('S') }), real, sample, production: false })).rejects.toThrow(); });
  it('says so when saved passages cannot be read', async () => { await refused(await make({ loadCase: async () => { throw new Error('/secret/path'); } })(req({ caseId: 'C1' })), 503, 'unavailable'); });
});

it('subsets a saved case without changing it, and refuses missing or repeated languages',async()=>{
 const run=make();
 for(const languages of [['en'],['en','en'],['en','pl']])await refused(await run(req({caseId:'C1',languages})),400,'bad-request');
 const subset=await last(await run(req({caseId:'C1',languages:['en','es']})));
 expect(subset.calls).toEqual({anchor:1,reader:1,challenge:1});
 expect(subset.result.alarms[0]?.kind).toBe('differs');
 expect(kase.passages).toHaveLength(3);
});
it('keeps a numerical conflict visible when a challenger cites real words to claim false equivalence',async()=>{
 const run=make({ask:async o=>o.name==='challenge'?{verdict:'same',reason:'same_value_written_differently',quote_a:'5,7%',quote_b:'15.7%'}:good(o)});
 const l=await last(await run(req({caseId:'C1'})));
 expect(l.result.alarms[0]).toMatchObject({kept:true,challenge:{disputed:true,explained:false}});
 expect(l.checkedByPerson).toBe(false);
});
it('does not call a passage clear when a digit is omitted or a printed unit is misread',async()=>{
 for(const mode of ['extra','unit']){
   const sample=passages('en','fr');
   if(mode==='extra')sample[0]!.text+=' 42 cases.';
   const run=make({ask:async o=>{
     const v=await good(o) as {items:{unit:string}[]};
     if(mode==='unit')v.items[0]!.unit='mg';
     return v;
   }});
   const l=await last(await run(req({passages:sample})));
   expect(l.result.status).toBe('cannot-tell');
 }
});

import {liveAsk} from '../src/core/model.ts';
it.each([429,503])('retries transient %d twice at most, then stops',async statusCode=>{
 vi.useFakeTimers();
 const transport=vi.fn(async()=>new Response('',{status:statusCode}));
 vi.stubGlobal('fetch',transport);
 try{
   const answer=liveAsk(KEY)({role:'reader',name:'anchor',system:'',user:'',schema:{}});
   const done=expect(answer).rejects.toThrow('The AI service returned an error');
   await vi.advanceTimersByTimeAsync(4501);
   await done;
   expect(transport).toHaveBeenCalledTimes(3);
 }finally{vi.useRealTimers()}
});
it('retries a transport failure once and never retries a permanent refusal',async()=>{
 const transport=vi.fn().mockRejectedValueOnce(Error('disconnected')).mockResolvedValue(new Response('',{status:403}));
 vi.stubGlobal('fetch',transport);
 await expect(liveAsk(KEY)({role:'reader',name:'anchor',system:'',user:'',schema:{}})).rejects.toThrow('(403)');
 expect(transport).toHaveBeenCalledTimes(2);
});
