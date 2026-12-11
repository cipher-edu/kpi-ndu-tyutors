import "server-only";
import type { SessionContext } from "@/server/auth";
import { getSyncStatus } from "@/server/monitoring";
import { hasPermission } from "@/server/rbac";
import { countUnassigned } from "@/server/students/unassigned";
import { countPendingVisits } from "@/server/visits";
import { countTrash } from "@/server/trash";
import { isFeatureEnabled } from "@/server/settings";
import { countUnread } from "./notifications/api.server";
import { syncIndicator, type ShellSync } from "./sync-indicator";

/*
 * Qobiq ma'lumotlari — YAGONA almashtiriladigan qatlam (server). Hammasi REAL (D-62d):
 *  - flaglar — B2 `isFeatureEnabled`;
 *  - bildirishnomalar — B3 `server/notify` (real hodisalar);
 *  - oxirgi sinxron — B3 `getSyncStatus` xulosasi (`GET /api/v1/sync/status` bilan bir xil servis, lokal DB, HEMIS chaqirilmaydi).
 * Badge'lar: "Tyutorsiz talabalar" (D-117, real son), "Tashriflar" — ko'rib chiqish kutayotganlar (D-120); `kpi/review-queue` — servis chiqmaguncha bo'sh (soxta son ko'rsatilmaydi).
 */

type FlagKey = Parameters<typeof isFeatureEnabled>[0];

const TRASH_PERMS = ["visits.create", "kpi.evidence.manage_own", "kpi.models.manage"] as const;

/** Menyuga ta'sir qiluvchi flaglar (UX §1.2 ⚑). */
const NAV_FLAGS = ["kpi.dean_precheck", "rating.visible_to_tutors", "contest.enabled"] as const satisfies readonly FlagKey[];

export type ShellData = {
  flags: Record<string, boolean>;
  /** nav item id → son (Navbat: menga tegishli submitted+in_review; Dalillarim: returned) */
  badges: Record<string, number>;
  unreadNotifications: number;
  /** Topbar sinxron indikatori (real holat); servis xatosida null — indikator "holat noma'lum" ko'rsatadi (soxta vaqt emas) */
  sync: ShellSync | null;
};

export async function getShellData(session: SessionContext): Promise<ShellData> {
  const [values, unread, sync, unassigned, pendingVisits, trash] = await Promise.all([
    Promise.all(NAV_FLAGS.map((k) => isFeatureEnabled(k).catch(() => false))),
    countUnread(session).catch(() => 0),
    shellSync(session).catch(() => null),
    // D-117: "Tyutorsiz talabalar" badge'i — real son (scope ichida, 60 s kesh); xato → badge yo'q (soxta 0 emas)
    hasPermission(session, "students.read") && session.grants.some((g) => g.role !== "tutor") ? countUnassigned(session).catch(() => 0) : Promise.resolve(0),
    // D-120: "Tashriflar" badge'i — ko'rib chiqish kutayotgan tashriflar (scope ichida); xato → badge yo'q
    hasPermission(session, "visits.read") ? countPendingVisits(session).catch(() => 0) : Promise.resolve(0),
    // D-128: "Savat" badge'i — ko'rinadigan o'chirilgan yozuvlar soni; xato → badge yo'q
    TRASH_PERMS.some((p) => hasPermission(session, p)) ? countTrash(session).catch(() => 0) : Promise.resolve(0),
  ]);
  const flags = Object.fromEntries(NAV_FLAGS.map((k, i) => [k, values[i]]));
  const badges: Record<string, number> = {};
  if (unassigned > 0) badges["students-unassigned"] = unassigned;
  if (trash > 0) badges.trash = trash;
  if (pendingVisits > 0) badges.visits = pendingVisits;
  return { flags, badges, unreadNotifications: unread, sync };
}

/**
 * Sinxron xulosasi. Qobiq uchun faqat `scope: "summary"` qismi kerak — admin uchun ham to'liq javob (xatolar, HEMIS yuklamasi)
 * har sahifa renderida hisoblanmasin deb servisga ruxsatsiz (grants: []) aktor beriladi: u faqat xulosani qaytaradi.
 */
async function shellSync(session: SessionContext): Promise<ShellSync> {
  const summary = await getSyncStatus({ userId: session.userId, grants: [], tutorId: null });
  return syncIndicator(summary, { canOpen: hasPermission(session, "sync.run") });
}
