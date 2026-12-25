import type { Ask } from './types.ts';

/** What produced the saved results on 25 December 2026. The saved answers are stored under these names, so do not change them. */
export const MODELS = { reader: { model: 'muse-spark-1.3', reasoning_effort: 'minimal' }, challenger: { model: 'muse-spark-1.2', reasoning_effort: 'low' } } as const;
/** The live check, through AIML API. Distinct model roles can still make correlated errors. */
export const LIVE = { reader: { model: 'openai/gpt-6-luna', reasoning_effort: 'low' }, challenger: { model: 'anthropic/claude-haiku-5.5', reasoning_effort: 'low' } } as const;
type Models = Record<'reader' | 'challenger', { model: string; reasoning_effort: string }>;
export type Usage = { role: string; model: string; ms: number; tokens: number; status: number };

/** Server side only. The key is never logged or included in an error. */
export const metaAsk = (key: string, onUsage?: (u: Usage) => void, timeoutMs?: number, signal?: AbortSignal): Ask => chatAsk('https://api.meta.ai/v1/chat/completions', MODELS, key, onUsage, timeoutMs, signal);
export const liveAsk = (key: string, onUsage?: (u: Usage) => void, timeoutMs?: number, signal?: AbortSignal, models: Models = LIVE): Ask => chatAsk('https://api.aimlapi.com/v1/chat/completions', models, key, onUsage, timeoutMs, signal, 8000);

function chatAsk(url: string, models: Models, key: string, onUsage: (u: Usage) => void = () => {}, timeoutMs = 60_000, signal?: AbortSignal, maxTokens?: number): Ask {
  return async o => {
    const cfg = models[o.role], t = Date.now();
    for (let attempt = 0; ; attempt++) {
      let r: Response;
      try {
        r = await fetch(url, { method: 'POST', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...cfg, ...(maxTokens ? { max_tokens: maxTokens } : {}), messages: [{ role: 'system', content: o.system }, { role: 'user', content: o.user }], response_format: { type: 'json_schema', json_schema: { name: o.name, strict: true, schema: o.schema } } }) });
      } catch { signal?.throwIfAborted(); if (attempt < 1) continue; throw new Error('The AI service did not answer in time'); }
      if ((r.status === 429 || r.status >= 500) && attempt < 2) { await new Promise(z => setTimeout(z, 1500 * (attempt + 1))); continue; }
      if (!r.ok) throw new Error(`The AI service returned an error (${r.status})`);
      const j = await r.json() as { choices?: { finish_reason?: string; message?: { content?: string } }[]; usage?: { total_tokens?: number } };
      onUsage({ role: o.role, model: cfg.model, ms: Date.now() - t, tokens: j.usage?.total_tokens ?? 0, status: r.status });
      const ch = j.choices?.[0];
      if (ch?.finish_reason === 'length' || !ch?.message?.content) throw new Error('The AI answer was cut off');
      try { return JSON.parse(ch.message.content); } catch { throw new Error('The AI returned an unreadable answer'); }
    }
  };
}
