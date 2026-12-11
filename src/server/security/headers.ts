/**
 * Xavfsizlik sarlavhalari — YAGONA MANBA (W4 audit, S-W4-01/S-W4-03): `next.config.ts` (barcha javoblar, statik fayllar ham)
 * va `src/middleware.ts` (sahifa/API javoblari + CSP) bir xil qiymat beradi.
 * Node/DB importlari YO'Q (Edge middleware va next.config ham import qiladi) — faqat Web API (`crypto`, `btoa`).
 */
export const PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(self), payment=(), usb=()";
export const HSTS_VALUE = "max-age=31536000; includeSubDomains";

/** HSTS'siz umumiy sarlavhalar (HSTS faqat prod + Secure cookie). */
export const BASE_SECURITY_HEADERS: readonly { key: string; value: string }[] = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

/** `next.config.ts` uchun: umumiy sarlavhalar + production'da HSTS. CSP bu yerda YO'Q (nonce so'rovga xos — faqat middleware). */
export function staticSecurityHeaders(isProd: boolean): { key: string; value: string }[] {
  return [...BASE_SECURITY_HEADERS, ...(isProd ? [{ key: "Strict-Transport-Security", value: HSTS_VALUE }] : [])];
}

/* ───────── Content-Security-Policy (S-W4-01) ───────── */

export const CSP_HEADER = "Content-Security-Policy";
/**
 * Middleware → server render so'rov sarlavhasi. Next o'z skriptlariga nonce'ni so'rovdagi `Content-Security-Policy`
 * sarlavhasidan avtomatik qo'yadi; `x-nonce` — ilovaning o'z `<Script nonce>` lari uchun (`cspNonce()`).
 */
export const NONCE_HEADER = "x-nonce";

const NONCE_RE = /^[A-Za-z0-9+/]{22}==$/;

/** Har so'rovga yangi nonce: 16 bayt CSPRNG → base64 (24 belgi). */
export function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Faqat `generateNonce()` shaklidagi qiymat (sarlavha in'ektsiyasidan himoya). */
export function isValidNonce(v: string | null | undefined): v is string {
  return !!v && NONCE_RE.test(v);
}

/**
 * Nonce'li CSP. `script-src 'strict-dynamic'`: faqat nonce'li skriptlar va ular yuklagan chunk'lar (CSP3'da `'self'`
 * e'tiborsiz — eski brauzerlar uchun qoladi). `style-src 'unsafe-inline'` — Tailwind/React `style={}` uchun.
 * Development: Next HMR/React Refresh uchun `'unsafe-eval'` va `ws:` — FAQAT `dev=true` (NODE_ENV=development) da.
 */
/**
 * D-118: Yandex Maps JS API 2.1 (CSP rejimi, `csp=true`) uchun minimal domenlar — Yandex hujjati "Content Security Policy"
 * bo'limidan, faqat ishlatiladigan qism (xarita, belgi, doira, chiziq; qidiruv/suggest/taksi/probka yo'q). FAQAT `/visits/*`.
 */
export const YANDEX_MAPS_CSP = {
  script: ["https://api-maps.yandex.ru", "https://*.api-maps.yandex.ru", "https://*.maps.yandex.net", "https://yandex.ru", "https://yastatic.net"],
  img: ["https://*.maps.yandex.net", "https://api-maps.yandex.ru", "https://*.api-maps.yandex.ru", "https://yandex.ru"],
  connect: ["https://api-maps.yandex.ru", "https://*.api-maps.yandex.ru", "https://*.maps.yandex.net", "https://yandex.ru"],
  frame: ["https://api-maps.yandex.ru"],
  /** Kalitsiz bepul xarita vidjeti (iframe `map-widget/v1`) — faqat frame-src (script-src emas). */
  widgetFrame: ["https://yandex.uz", "https://yandex.ru"],
  style: ["blob:"],
} as const;

/** Xarita yuklanadigan sahifalar (CSP kengaytmasi faqat shu yerda). */
export function mapsAllowedPath(pathname: string): boolean {
  return pathname === "/visits" || pathname.startsWith("/visits/");
}

export function buildCsp(nonce: string, opts: { dev: boolean; maps?: boolean }): string {
  if (!isValidNonce(nonce)) throw new Error("CSP nonce noto'g'ri");
  const m = opts.maps ? YANDEX_MAPS_CSP : null;
  const directives: [string, string[]][] = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(opts.dev ? ["'unsafe-eval'"] : []), ...(m?.script ?? [])]],
    ["style-src", ["'self'", "'unsafe-inline'", ...(m?.style ?? [])]],
    ["img-src", ["'self'", "data:", "blob:", ...(m?.img ?? [])]],
    ["font-src", ["'self'", "data:"]],
    ["connect-src", ["'self'", ...(opts.dev ? ["ws:"] : []), ...(m?.connect ?? [])]],
    ...(m ? ([["frame-src", [...m.frame, ...m.widgetFrame]], ["child-src", [...m.frame, ...m.widgetFrame]]] as [string, string[]][]) : []),
    ["frame-ancestors", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["object-src", ["'none'"]],
  ];
  return directives.map(([k, v]) => `${k} ${v.join(" ")}`).join("; ");
}
