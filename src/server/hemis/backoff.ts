/**
 * Exponential backoff (BRIEF qoida 4): 1 → 2 → 4 → 8 → 16 s, max 5 urinish, ±20% jitter.
 * Toza modul — testlanadi.
 */
export const BACKOFF_BASE_MS = 1000;
export const BACKOFF_MAX_ATTEMPTS = 5;

/** `attempt` — 1 dan (1-qayta urinishdan oldingi kutish = base). */
export function backoffDelayMs(attempt: number, opts: { baseMs?: number; jitter?: number; random?: () => number } = {}): number {
  const base = opts.baseMs ?? BACKOFF_BASE_MS;
  const jitter = opts.jitter ?? 0.2;
  const rnd = opts.random ?? Math.random;
  const raw = base * 2 ** Math.max(0, attempt - 1);
  const j = 1 + (rnd() * 2 - 1) * jitter;
  return Math.max(0, Math.round(raw * j));
}

/** `Retry-After` sarlavhasi (soniya yoki HTTP sana) → ms. Noto'g'ri → null. */
export function parseRetryAfter(v: string | null | undefined, now = Date.now()): number | null {
  if (!v) return null;
  const s = v.trim();
  if (/^\d+$/.test(s)) return Number(s) * 1000;
  const t = Date.parse(s);
  return Number.isFinite(t) ? Math.max(0, t - now) : null;
}
