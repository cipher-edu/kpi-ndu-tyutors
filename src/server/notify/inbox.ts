/**
 * B3 · `GET /api/v1/notifications` (ARCH §9.2) — REAL hodisalardan yig'iladi (D-62d: mock yo'q).
 *
 * `notifications` jadvali (ARCH §6 #62) hali sxemada yo'q (B1) — shu sabab bildirishnomalar mavjud real yozuvlardan hosil qilinadi:
 *  - `role`        — foydalanuvchiga oxirgi 90 kunda berilgan rollar (`user_roles`);
 *  - `sync_error`  — oxirgi 7 kundagi muvaffaqiyatsiz/qisman sinxronlar (`sync_runs`) — faqat `integrations.read`/`sync.run`;
 *  - `anomaly`     — ochiq anomaliyalar (`anomalies`) — faqat `settings.manage`;
 *  - `system`      — tyutorga: biriktirilgan talaba yo'q (Q-02) — real holat.
 * O'qilgan belgisi saqlanmaydi (jadval yo'q) → `readAt: null`, `meta.readTracking: false`. Istisno: hal bo'lgan sinxron xatosi
 * (keyin shu resurs muvaffaqiyatli sinxronlangan) — `readAt` = hal bo'lgan vaqt, sarlavhada "hal qilindi" (I-QX06). PII/token yo'q.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import type { Actor } from "../http/service";
import { parseInput } from "../http/validation";
import { hasPermission } from "../rbac";

export const NOTIFICATION_KINDS = ["sla", "returned", "review", "result", "period", "sync_error", "anomaly", "report", "role", "system"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export type NotificationDto = { id: string; kind: NotificationKind; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string };

export const NotificationsQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  size: z.coerce.number().int().min(1).max(200).default(50),
  kind: z.enum(NOTIFICATION_KINDS).optional(),
});

const ROLE_LABEL: Record<string, string> = {
  superadmin: "Superadmin",
  admin: "Administrator",
  leadership: "Rahbariyat",
  commission: "Komissiya a'zosi",
  commission_chair: "Komissiya raisi",
  prevention_inspector: "Profilaktika inspektori",
  dean: "Dekanat",
  tutor: "Tyutor",
};

const RESOURCE_LABEL: Record<string, string> = {
  departments: "Bo'limlar",
  groups: "Guruhlar",
  classifiers: "Klassifikatorlar",
  employees: "Xodimlar",
  students: "Talabalar",
  tutor_links: "Tyutor biriktirishlari",
  student_status: "Talaba holati",
  status_events: "Holat tarixi",
  student_gpa: "GPA",
  attendance: "Davomat",
  contracts: "Kontrakt",
  all: "To'liq sinxron",
};

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const iso = (v: unknown) => new Date(v instanceof Date ? v.getTime() : String(v)).toISOString();

export async function listNotifications(actor: Actor, input: URLSearchParams | Record<string, string | undefined> = {}, now = new Date()) {
  const q = parseInput(NotificationsQuery, input instanceof URLSearchParams ? Object.fromEntries(input) : input);
  const day = 86_400_000;
  const out: NotificationDto[] = [];

  const roles = rowsOf(
    await db.execute(sql`
      select id, role, created_at from user_roles
       where user_id = ${actor.userId} and valid_to is null and created_at >= ${new Date(now.getTime() - 90 * day).toISOString()}::timestamptz
       order by created_at desc limit 20`),
  );
  for (const r of roles) {
    out.push({ id: `role:${r.id}`, kind: "role", title: `Sizga rol berildi: ${ROLE_LABEL[String(r.role)] ?? String(r.role)}`, body: null, link: "/", readAt: null, createdAt: iso(r.created_at) });
  }

  if (hasPermission(actor, "integrations.read") || hasPermission(actor, "sync.run")) {
    const runs = rowsOf(
      await db.execute(sql`
        select r.id, r.resource, r.status, r.error, r.errors_count, coalesce(r.finished_at, r.started_at, r.created_at) as at,
               (select min(coalesce(s2.finished_at, s2.created_at)) from sync_runs s2
                 where s2.resource = r.resource and s2.status = 'success' and s2.created_at > r.created_at) as resolved_at
          from sync_runs r
         where r.status in ('failed', 'partial') and r.created_at >= ${new Date(now.getTime() - 7 * day).toISOString()}::timestamptz
         order by r.created_at desc limit 50`),
    );
    for (const r of runs) {
      const label = RESOURCE_LABEL[String(r.resource)] ?? String(r.resource);
      const failed = r.status === "failed";
      // I-QX06: keyingi muvaffaqiyatli run hodisani yopadi → "hal qilindi" (faol emas, qo'ng'iroqcha hisobiga kirmaydi).
      const resolvedAt = r.resolved_at ? iso(r.resolved_at) : null;
      out.push({
        id: `sync_run:${r.id}`,
        kind: "sync_error",
        title: `${failed ? `Sinxron xatosi: ${label}` : `Sinxron qisman bajarildi: ${label}`}${resolvedAt ? " — hal qilindi" : ""}`,
        // `error` — qisqa kod (RATE_LIMITED, no_tutor_pin…), PII yo'q
        body: [r.error ? `Kod: ${String(r.error).slice(0, 60)}` : null, Number(r.errors_count) ? `Rad etilgan yozuvlar: ${Number(r.errors_count)}` : null].filter(Boolean).join(" · ") || null,
        link: "/settings/sync",
        readAt: resolvedAt,
        createdAt: iso(r.at),
      });
    }
  }

  if (hasPermission(actor, "settings.manage")) {
    const an = rowsOf(await db.execute(sql`select id, rule, severity, detected_at from anomalies where status = 'open' order by detected_at desc limit 50`));
    for (const r of an) {
      out.push({ id: `anomaly:${r.id}`, kind: "anomaly", title: `Anomaliya: ${String(r.rule)} (${String(r.severity)})`, body: null, link: "/settings/sync?tab=anomalies", readAt: null, createdAt: iso(r.detected_at) });
    }
  }

  if (actor.tutorId) {
    const [t] = rowsOf(
      await db.execute(sql`select t.updated_at, (select count(*)::int from tutor_students ts where ts.tutor_id = t.id and ts.valid_to is null) as n from tutors t where t.id = ${actor.tutorId}`),
    );
    if (t && Number(t.n) === 0) {
      out.push({
        id: `system:no_tutor_links:${actor.tutorId}`,
        kind: "system",
        title: "Sizga hali talabalar biriktirilmagan",
        body: "Guruhlar HEMIS tyutor kabineti orqali yoki administrator tomonidan biriktiriladi.",
        link: "/me",
        readAt: null,
        createdAt: iso(t.updated_at),
      });
    }
  }

  const filtered = (q.kind ? out.filter((x) => x.kind === q.kind) : out).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  return {
    items: filtered.slice((q.page - 1) * q.size, q.page * q.size),
    total: filtered.length,
    /** Faol (hal bo'lmagan) hodisalar — hal qilingan sinxron xatolari (`readAt` = hal bo'lgan vaqt) kirmaydi. */
    unread: out.filter((x) => !x.readAt).length,
    page: q.page,
    size: q.size,
    readTracking: false as const,
  };
}
