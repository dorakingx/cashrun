import { NextResponse } from 'next/server';
import { ZodError, type ZodType, type ZodTypeDef } from 'zod';
import { InputError } from './service';

// Per-client limit so one browser cannot use up the shared provider queue (in-process, per instance).
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 40;
const hits = new Map<string, number[]>();
function limited(req: Request): boolean {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || req.headers.get('x-real-ip') || 'local';
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > MAX_PER_WINDOW;
}

export async function handle<T>(req: Request, schema: ZodType<T, ZodTypeDef, unknown>, fn: (body: T, signal: AbortSignal) => Promise<unknown>) {
  const len = Number(req.headers.get('content-length') ?? '0');
  if (len > 4000) return NextResponse.json({ error: { field: 'body', message: 'Request too large' } }, { status: 413 });
  let raw: unknown;
  try {
    const text = await req.text();
    if (text.length > 4000) return NextResponse.json({ error: { field: 'body', message: 'Request too large' } }, { status: 413 });
    raw = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: { field: 'body', message: 'Invalid JSON' } }, { status: 400 });
  }
  try {
    const body = schema.parse(raw);
    // only live requests reach paid/limited providers, so only they count toward the per-client limit
    if ((body as { mode?: string }).mode === 'live' && limited(req)) return NextResponse.json({ error: { field: null, message: 'Too many requests from this browser — wait a minute.' } }, { status: 429 });
    const data = await fn(body, req.signal);
    return NextResponse.json({ ...(data as object), serverTime: new Date().toISOString() }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: { field: e.issues[0]?.path.join('.') ?? 'body', message: e.issues[0]?.message ?? 'Invalid input' } }, { status: 400 });
    if (e instanceof InputError) return NextResponse.json({ error: { field: e.field, message: e.message } }, { status: 400 });
    console.error('[cashrun] route error', (e as Error)?.name);
    return NextResponse.json({ error: { field: null, message: 'Server error' } }, { status: 500 });
  }
}
