import { NextResponse } from 'next/server';
import { ZodError, type ZodType, type ZodTypeDef } from 'zod';
import { InputError } from './service';

export async function handle<T>(req: Request, schema: ZodType<T, ZodTypeDef, unknown>, fn: (body: T, signal: AbortSignal) => Promise<unknown>) {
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
    const data = await fn(body, req.signal);
    return NextResponse.json(data, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: { field: e.issues[0]?.path.join('.') ?? 'body', message: e.issues[0]?.message ?? 'Invalid input' } }, { status: 400 });
    if (e instanceof InputError) return NextResponse.json({ error: { field: e.field, message: e.message } }, { status: 400 });
    console.error('[cashrun] route error', (e as Error)?.name);
    return NextResponse.json({ error: { field: null, message: 'Server error' } }, { status: 500 });
  }
}
