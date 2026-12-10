/**
 * IP aniqlash va Origin tekshiruvi. Node importlari YO'Q — middleware (Edge) ham ishlatadi.
 * TRUST_PROXY=1 (nginx ortida): X-Forwarded-For ning eng o'ngdagi qiymati (proksi yozgani); aks holda ham eng o'ngdagi
 * (Next o'zi to'ldiradi). IP topilmasa — "anon:<hash>" (umumiy bucket yo'q).
 */
type HeaderBag = { get(name: string): string | null };

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function isValidIp(s: string): boolean {
  if (typeof s !== "string" || s.length === 0 || s.length > 45) return false;
  if (IPV4.test(s)) return true;
  if (!s.includes(":") || !/^[0-9a-fA-F:.]+$/.test(s)) return false;
  try {
    new URL(`http://[${s}]/`);
    return true;
  } catch {
    return false;
  }
}

export function normalizeIp(raw: string | null | undefined): string | null {
  let s = raw?.trim();
  if (!s) return null;
  if (s.startsWith("[") && s.includes("]")) s = s.slice(1, s.indexOf("]"));
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(s);
  if (mapped) s = mapped[1];
  if (!isValidIp(s)) return null;
  return s.includes(":") ? s.toLowerCase() : s;
}

function fallbackKey(h: HeaderBag): string {
  const src = `${h.get("user-agent") ?? ""}|${h.get("accept-language") ?? ""}`;
  let x = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) {
    x ^= src.charCodeAt(i);
    x = Math.imul(x, 0x01000193) >>> 0;
  }
  return `anon:${x.toString(16).padStart(8, "0")}`;
}

export function ipFromHeaders(h: HeaderBag): string {
  const list = (h.get("x-forwarded-for") ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (process.env.TRUST_PROXY === "1") {
    const hops = Math.max(1, Math.min(5, Number(process.env.TRUST_PROXY_HOPS) || 1));
    return normalizeIp(list[list.length - hops]) ?? fallbackKey(h);
  }
  return normalizeIp(list[list.length - 1]) ?? normalizeIp(h.get("x-real-ip")) ?? fallbackKey(h);
}

/** Ruxsat etilgan origin: APP_ORIGIN (normallashtirilgan). Yo'q bo'lsa — so'rov URL origin'i (dev). */
export function appOrigin(fallbackUrl?: string): string | null {
  const raw = process.env.APP_ORIGIN?.trim();
  try {
    if (raw) return new URL(raw).origin;
    return fallbackUrl ? new URL(fallbackUrl).origin : null;
  } catch {
    return null;
  }
}

/**
 * CSRF (§12): o'zgartiruvchi so'rovda Origin (yo'q bo'lsa Referer) APP_ORIGIN ga teng bo'lishi shart.
 * Ikkalasi ham yo'q — rad.
 */
export function originAllowed(h: HeaderBag, requestUrl?: string): boolean {
  const allowed = appOrigin(requestUrl);
  if (!allowed) return false;
  const origin = h.get("origin");
  if (origin) return origin !== "null" && safeOrigin(origin) === allowed;
  const ref = h.get("referer");
  return !!ref && safeOrigin(ref) === allowed;
}

function safeOrigin(v: string): string | null {
  try {
    return new URL(v).origin;
  } catch {
    return null;
  }
}
