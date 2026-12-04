import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { AppError } from './errors.js';

/** Wrap a route handler: JSON responses, readable errors, no stack traces leaked. */
export function route(handler) {
  return async (req, ctx) => {
    try {
      const result = await handler(req, ctx);
      return result instanceof Response ? result : NextResponse.json(result ?? { ok: true });
    } catch (err) {
      if (err instanceof AppError) return NextResponse.json({ error: err.message }, { status: err.status });
      if (err instanceof ZodError) {
        const msg = err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
        return NextResponse.json({ error: msg }, { status: 400 });
      }
      console.error('[api]', req.method, req.url, err);
      return NextResponse.json({ error: 'Something went wrong' }, { status: 500 });
    }
  };
}

export async function body(req, schema) {
  const json = await req.json().catch(() => {
    throw new AppError('Request body must be JSON');
  });
  return schema.parse(json);
}
