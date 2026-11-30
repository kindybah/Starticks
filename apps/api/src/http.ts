import type { Context } from 'hono';
import type { ZodType } from 'zod';

export class ApiError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 429, message: string, public issues?: Record<string, string>) {
    super(message);
  }
}

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  const issues: Record<string, string> = {};
  for (const i of r.error.issues) {
    const key = i.path.join('.') || '_';
    issues[key] ??= i.message;
  }
  throw new ApiError(400, Object.values(issues)[0] ?? 'Invalid request', issues);
}

export async function body(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new ApiError(400, 'Expected a JSON body');
  }
}

