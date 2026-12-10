/**
 * B3 · JSON javob konverti (§9.1): `{ data }`, `{ data, meta }`, 201, 202 `{data:{jobId}}`, xato `{ error }`.
 * Har javobda `Cache-Control: no-store, private` (shaxsiy ma'lumot keshlanmaydi).
 */
import { AppError, coerceAppError, STATUS_BY_CODE, type ErrorCode, type FieldErrors } from "./errors";

export const NO_STORE = "no-store, private";

export type ListMeta = { page: number; size: number; total: number; asOf?: string };
export type DataEnvelope<T> = { data: T };
export type ListEnvelope<T> = { data: T[]; meta: ListMeta };
export type ErrorEnvelope = {
  error: { code: ErrorCode; message: string; fields?: FieldErrors; requestId?: string; [k: string]: unknown };
};

function headersWith(init?: ResponseInit, extra?: Record<string, string>): Headers {
  const h = new Headers(init?.headers);
  if (!h.has("Content-Type")) h.set("Content-Type", "application/json; charset=utf-8");
  if (!h.has("Cache-Control")) h.set("Cache-Control", NO_STORE);
  if (extra) for (const [k, v] of Object.entries(extra)) h.set(k, v);
  return h;
}

export function json(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), { ...init, headers: headersWith(init) });
}

export function ok<T>(data: T, init?: ResponseInit): Response {
  return json({ data } satisfies DataEnvelope<T>, { status: 200, ...init });
}

export function created<T>(data: T, init?: ResponseInit): Response {
  return json({ data } satisfies DataEnvelope<T>, { ...init, status: 201 });
}

/** Asinxron ish navbatga qo'yildi (§9.1): 202 `{ data: { jobId } }`. */
export function accepted(jobId: string, init?: ResponseInit): Response {
  return json({ data: { jobId } } satisfies DataEnvelope<{ jobId: string }>, { ...init, status: 202 });
}

export function list<T>(data: T[], meta: ListMeta, init?: ResponseInit): Response {
  return json({ data, meta } satisfies ListEnvelope<T>, { status: 200, ...init });
}

export function noContent(init?: ResponseInit): Response {
  const h = new Headers(init?.headers);
  if (!h.has("Cache-Control")) h.set("Cache-Control", NO_STORE);
  return new Response(null, { ...init, status: 204, headers: h });
}

export function errorBody(err: AppError, requestId?: string): ErrorEnvelope {
  return {
    error: {
      ...(err.details ?? {}),
      code: err.code,
      message: err.message,
      ...(err.fields && Object.keys(err.fields).length ? { fields: err.fields } : {}),
      ...(requestId ? { requestId } : {}),
    },
  };
}

/** Har qanday tashlangan narsani xavfsiz xato javobiga aylantiradi. Noma'lum xato → 500 "Ichki xatolik". */
export function toErrorResponse(e: unknown, requestId?: string): Response {
  const err = coerceAppError(e) ?? new AppError("INTERNAL", "Ichki xatolik");
  const extra: Record<string, string> = { "Cache-Control": NO_STORE, ...(err.headers ?? {}) };
  if (requestId) extra["X-Request-Id"] = requestId;
  return new Response(JSON.stringify(errorBody(err, requestId)), {
    status: STATUS_BY_CODE[err.code],
    headers: headersWith(undefined, extra),
  });
}

/** Ballar API'da 2 xonali `number` (D-40). Centi-butun → number. */
export function centiToNumber(centi: number): number {
  return Math.round(centi) / 100;
}
