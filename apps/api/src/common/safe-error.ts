/**
 * What it is safe to write to a log about an error (PLAT-8, docs/engineering/OBSERVABILITY.md).
 *
 * An error MESSAGE is untrusted text. Prisma's quote the arguments of the failed call, a database error quotes the offending value, a JSON parser quotes the
 * start of what it could not parse, and an upstream API can echo the request. On this API those hold a position, a phone number, an allergy, or what a person
 * typed to an assistant. So a log gets the error's KIND and a short machine code, and the stack's FRAMES (file and line, which say where), and never the message.
 * The reference the caller logs beside it is how a person finds the line.
 */
interface Coded { code?: unknown; status?: unknown; statusCode?: unknown; meta?: { target?: unknown; modelName?: unknown } }

const SHORT_CODE = /^[A-Za-z0-9_.-]{1,40}$/;
const asCode = (v: unknown): string | null => (typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' && SHORT_CODE.test(v) ? v : null);

/** `Name`, plus a status or database code and, for Prisma, the model and the FIELD NAMES (never values). */
export function safeError(e: unknown): string {
  if (!(e instanceof Error)) return typeof e;
  const c = e as Error & Coded;
  const parts = [e.name];
  const code = asCode(c.code) ?? asCode(c.status) ?? asCode(c.statusCode);
  if (code) parts.push(`code=${code}`);
  const model = asCode(c.meta?.modelName);
  if (model) parts.push(`model=${model}`);
  const target = Array.isArray(c.meta?.target) ? c.meta.target.map(asCode).filter((x): x is string => x !== null).join(',') : asCode(c.meta?.target);
  if (target) parts.push(`fields=${target}`);
  return parts.join(' ');
}

/** The stack's frames only ("at fn (file:line:col)"): where, and no message. At most `max` of them. */
export function safeFrames(e: unknown, max = 12): string {
  if (!(e instanceof Error) || typeof e.stack !== 'string') return '';
  return e.stack.split('\n').filter(l => /^\s+at /.test(l)).slice(0, max).join('\n');
}

/** For an error line: the kind and code, then the frames. */
export const safeDetail = (e: unknown): string => [safeError(e), safeFrames(e)].filter(Boolean).join('\n');
