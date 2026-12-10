/**
 * HEMIS javob konvertlari (§10.1). Toza modul (server-only'siz test qilinadi).
 *   - OAuth (token, user): ba'zan `{data:{…}}` ichida → `unwrapData`.
 *   - Tutor API: `{ok, status_code, data|result, description}`; 200 + `ok:false` ham xato; `CAPTCHA` → CAPTCHA_REQUIRED.
 *   - Backend API: `{success, data, error}`; ro'yxat `data.items` + `data.pagination`; `success:false` — xato.
 * Xato matnida HEMIS xom javobi YO'Q (faqat kod).
 */
import { HemisError } from "./errors";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * `{data:{…}}` → ichki obyekt (faqat `data` obyekt bo'lsa va tashqi obyektda kutilgan kalit bo'lmasa).
 * `expectKey` — tashqi darajada bo'lsa, o'rash yo'q deb hisoblanadi (masalan `access_token`, `id`).
 */
export function unwrapData(body: unknown, expectKey?: string): unknown {
  if (!isObj(body)) return body;
  if (expectKey && expectKey in body) return body;
  if (isObj(body.data)) return body.data;
  return body;
}

/** Tutor API konverti → payload (`data` yoki `result`). */
export function unwrapTutor(body: unknown): unknown {
  if (!isObj(body)) throw new HemisError("BAD_RESPONSE");
  if (body.ok === false || body.success === false) {
    const desc = typeof body.description === "string" ? body.description : typeof body.error === "string" ? body.error : "";
    if (/captcha/i.test(desc)) throw new HemisError("CAPTCHA_REQUIRED", { status: numOrNull(body.status_code) });
    const sc = numOrNull(body.status_code);
    throw new HemisError(sc === 401 || sc === 403 ? "UNAUTHORIZED" : "CLIENT_ERROR", { status: sc });
  }
  if ("data" in body && body.data !== undefined && body.data !== null) return body.data;
  if ("result" in body && body.result !== undefined) return body.result;
  if (body.ok === true) return body.data ?? body.result ?? null;
  throw new HemisError("BAD_RESPONSE");
}

/** Backend API konverti → `data`. */
export function unwrapBackend(body: unknown): unknown {
  if (!isObj(body)) throw new HemisError("BAD_RESPONSE");
  if (body.success !== true) {
    throw new HemisError("CLIENT_ERROR", { status: numOrNull(body.code) });
  }
  return body.data;
}

export type Pagination = { totalCount: number; pageSize: number; pageCount: number; page: number };

/** Backend ro'yxati: `data.items` + `data.pagination` (yo'q bo'lsa bitta sahifa). */
export function unwrapBackendList(body: unknown): { items: unknown[]; pagination: Pagination } {
  const data = unwrapBackend(body);
  if (!isObj(data) || !Array.isArray(data.items)) throw new HemisError("BAD_RESPONSE");
  const p = isObj(data.pagination) ? data.pagination : {};
  const items = data.items;
  const pageSize = posInt(p.pageSize) ?? items.length;
  const totalCount = posInt(p.totalCount) ?? items.length;
  const pageCount = posInt(p.pageCount) ?? Math.max(1, pageSize ? Math.ceil(totalCount / pageSize) : 1);
  const page = posInt(p.page) ?? 1;
  return { items, pagination: { totalCount, pageSize, pageCount, page } };
}

function numOrNull(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function posInt(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
}
