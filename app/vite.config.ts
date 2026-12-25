import { defineConfig } from 'vitest/config';
import { loadEnv, type Plugin } from 'vite';
import { Readable } from 'node:stream';

/** Runs api/check.ts during development the same way the host does: GET() and POST(Request) => Response. */
const api = (): Plugin => ({ name: 'api', configureServer(server) {
  server.middlewares.use('/api/check', async (req, res) => {
    const mod = await server.ssrLoadModule('/api/check.ts') as { GET(): Response; POST(r: Request): Promise<Response> };
    if (req.method === 'GET') { const r = mod.GET(); res.statusCode = r.status; r.headers.forEach((v, k) => res.setHeader(k, v)); res.end(await r.text()); return; }
    if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
    const headers = new Headers(), gone = new AbortController(); res.on('close', () => gone.abort()); for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    headers.set('x-forwarded-for', req.socket.remoteAddress ?? 'local');
    const r = await mod.POST(new Request('http://localhost/api/check', { method: 'POST', headers, signal: gone.signal, body: Readable.toWeb(req) as ReadableStream, duplex: 'half' } as RequestInit));
    res.statusCode = r.status; r.headers.forEach((v, k) => res.setHeader(k, v));
    if (r.body) Readable.fromWeb(r.body as never).pipe(res); else res.end();
  });
} });

export default defineConfig(({ mode }) => {
  // The key stays in the server process. It has no VITE_ prefix, so it is never put in the page.
  // An empty value left from an earlier start would win over the file, so clear it first.
  if (!process.env.AIML_API_KEY) delete process.env.AIML_API_KEY;
  process.env.AIML_API_KEY ??= loadEnv(mode, new URL('..', import.meta.url).pathname.replace(/^\/(?=\w:)/, ''), 'AIML_API_KEY').AIML_API_KEY;
  return { test: { include: ['tests/**/*.test.ts'] }, plugins: [api()], server: { port: Number(process.env.PORT ?? 5180), strictPort: true } };
});
