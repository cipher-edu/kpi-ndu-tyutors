import "server-only";
import { hemisCallbackPath, HEMIS_PORTALS, type HemisPortal } from "@/server/auth/constants";
import { oauthRedirectUri } from "@/server/settings";

/** Lokal dev origin (ARCHITECTURE §0: HEMIS `localhost`ni rad etadi). */
export const DEV_ORIGIN = "http://127.0.0.1:3200";

export type CallbackRow = { env: "current" | "dev"; label: string; url: string };
export type CallbackSet = { ok: true; byPortal: Record<HemisPortal, CallbackRow[]>; origin: string } | { ok: false; message: string };

/**
 * HEMIS OAuth client'ga yoziladigan redirect_uri — FAQAT `APP_ORIGIN` + qat'iy yo'l (B2 `oauthRedirectUri`, Host sarlavhasidan emas).
 * Joriy muhit dev bo'lmasa, dev qatori ham ko'rsatiladi (bitta client'ga vergul bilan ikkalasi yoziladi).
 */
export function hemisCallbacks(): CallbackSet {
  try {
    const current = Object.fromEntries(HEMIS_PORTALS.map((p) => [p, oauthRedirectUri(p)])) as Record<HemisPortal, string>;
    const origin = new URL(current.employee).origin;
    const isDev = origin === DEV_ORIGIN;
    const byPortal = Object.fromEntries(
      HEMIS_PORTALS.map((p) => {
        const rows: CallbackRow[] = [{ env: "current", label: isDev ? "Lokal dev" : "Production", url: current[p] }];
        if (!isDev) rows.push({ env: "dev", label: "Lokal dev", url: `${DEV_ORIGIN}${hemisCallbackPath(p)}` });
        return [p, rows];
      }),
    ) as Record<HemisPortal, CallbackRow[]>;
    return { ok: true, byPortal, origin };
  } catch {
    return { ok: false, message: "APP_ORIGIN o'rnatilmagan yoki noto'g'ri — callback manzilini yasab bo'lmaydi. Server env'ini tekshiring." };
  }
}

/** Portal hostlari (ko'rsatish uchun; sir emas). */
export function portalHost(portal: HemisPortal): string {
  const raw = portal === "employee" ? process.env.HEMIS_EMPLOYEE_PORTAL_URL : process.env.HEMIS_STUDENT_PORTAL_URL;
  try {
    return raw ? new URL(raw).host : portal === "employee" ? "hemis.nspi.uz" : "student.nspi.uz";
  } catch {
    return portal === "employee" ? "hemis.nspi.uz" : "student.nspi.uz";
  }
}

export function hemisApiBaseUrl(): string {
  return process.env.HEMIS_API_BASE_URL?.trim() || "https://student.nspi.uz/rest";
}
