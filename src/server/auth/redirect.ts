/**
 * Login'dan keyingi `next` yo'lini tozalash (§4.2 `safeNextPath`): faqat shu origin ichidagi nisbiy yo'l.
 * Boshqaruv belgilari, teskari slash, "//", sxemalar rad; /login, /api ga qaytmaydi. Toza modul (Edge ham).
 */
const BAD = /[\u0000-\u001F\u007F\\]/;

export function safeNextPath(v: unknown, fallback = "/dashboard"): string {
  if (typeof v !== "string" || v.length === 0 || v.length > 500) return fallback;
  if (!v.startsWith("/") || v.startsWith("//") || BAD.test(v)) return fallback;
  let decoded = v;
  try {
    decoded = decodeURIComponent(v);
  } catch {
    return fallback;
  }
  if (decoded.startsWith("//") || BAD.test(decoded)) return fallback;
  let u: URL;
  try {
    u = new URL(v, "http://internal.invalid");
  } catch {
    return fallback;
  }
  if (u.origin !== "http://internal.invalid") return fallback;
  const path = u.pathname + u.search + u.hash;
  if (path.startsWith("//")) return fallback;
  const p = u.pathname;
  if (p === "/login" || p.startsWith("/login/") || p === "/api" || p.startsWith("/api/")) return fallback;
  return path;
}

/** `/login?next=` manzili (I-47). `next` — `safeNextPath` bilan tozalangan; bo'sh yoki "/" bo'lsa query yo'q. Nisbiy. */
export function loginRedirectPath(nextPath: string | null | undefined): string {
  const next = safeNextPath(nextPath, "");
  return next && next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login";
}
