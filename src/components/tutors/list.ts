/*
 * URL query yordamchilari (ARCH §9.1 / UX §1.4): `?q=&sort=-field&page=2&size=50` + filtrlar. Sof funksiyalar (server/client).
 */

export type SearchParams = Record<string, string | string[] | undefined>;

export const PAGE_SIZES = [50, 100, 200] as const;

export function one(sp: SearchParams, key: string): string | undefined {
  const v = sp[key];
  const s = Array.isArray(v) ? v[0] : v;
  return s == null || s === "" ? undefined : s;
}

/** Whitelist'dagi qiymat yoki undefined. */
export function oneOf<T extends string>(sp: SearchParams, key: string, allowed: readonly T[]): T | undefined {
  const v = one(sp, key);
  return v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}

/** Joriy query'ni o'zgartirib href yasash (server va client uchun). `undefined`/"" → kalit o'chiriladi. */
export function hrefWith(path: string, sp: SearchParams, patch: Record<string, string | number | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    const s = Array.isArray(v) ? v[0] : v;
    if (s != null && s !== "") u.set(k, s);
  }
  for (const [k, v] of Object.entries(patch)) {
    if (v == null || v === "") u.delete(k);
    else u.set(k, String(v));
  }
  const qs = u.toString();
  return qs ? `${path}?${qs}` : path;
}
