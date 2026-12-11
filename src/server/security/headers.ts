/**
 * Xavfsizlik sarlavhalari — YAGONA MANBA (W4 audit, S-W4-03): `next.config.ts` (barcha javoblar) va `src/middleware.ts`
 * (middleware javoblari) bir xil qiymat beradi. Node/DB importlari YO'Q (Edge va next.config ham import qiladi).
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
