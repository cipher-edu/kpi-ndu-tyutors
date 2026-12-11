/**
 * B3 · `GET /api/v1/notifications` (ARCH §9.2) — REAL hodisalardan yig'iladi (D-62d: mock yo'q).
 *
 * `notifications` jadvali (ARCH §6 #62) hali sxemada yo'q (B1) — shu sabab bildirishnomalar mavjud real yozuvlardan hosil qilinadi:
 *  - `role`        — foydalanuvchiga oxirgi 90 kunda berilgan rollar (`user_roles`);
 *  - `sync_error`  — oxirgi 7 kundagi muvaffaqiyatsiz/qisman sinxronlar (`sync_runs`) — faqat `integrations.read`/`sync.run`;
 *  - `anomaly`     — ochiq anomaliyalar (`anomalies`) — faqat `settings.manage`;
 *  - `system`      — tyutorga: biriktirilgan talaba yo'q (Q-02) — real holat;
 *  - `review`      — tyutorga: oxirgi 30 kunda rad etilgan tashriflari (D-120, sabab bilan).
 * D-121: `notifications` (saqlangan) qo'shildi, o'qilgan belgisi `notification_reads` da → `meta.readTracking: true`.
 * (Eski izoh:) O'qilgan belgisi saqlanmaydi (jadval yo'q) → `readAt: null`, `meta.readTracking: false`. Istisno: hal bo'lgan sinxron xatosi
 * (keyin shu resurs muvaffaqiyatli sinxronlangan) — `readAt` = hal bo'lgan vaqt, sarlavhada "hal qilindi" (I-QX06). PII/token yo'q.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import type { Actor } from "../http/service";
import { parseInput } from "../http/validation";
import { hasPermission } from "../rbac";

export const NOTIFICATION_KINDS = ["sla", "returned", "review", "result", "period", "sync_error", "anomaly", "report", "role", "system", "attendance", "visit", "digest", "monitoring"] as const;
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

  if (actor.tutorId) {
    // D-120: tyutorga — oxirgi 30 kunda rad etilgan tashriflari (sabab bilan). Qayta qabul qilinsa ro'yxatdan chiqadi.
    const rej = rowsOf(
      await db.execute(sql`select v.id, v.review_note, v.reviewed_at, v.visited_at from visits v
        where v.tutor_id = ${actor.tutorId} and v.deleted_at is null and v.review_status = 'rejected' and v.reviewed_at >= ${new Date(now.getTime() - 30 * day).toISOString()}::timestamptz
        order by v.reviewed_at desc limit 30`),
    );
    for (const r of rej) {
      out.push({ id: `visit_rejected:${r.id}`, kind: "review", title: `Tashrifingiz rad etildi (${new Intl.DateTimeFormat("uz-UZ", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso(r.visited_at)))})`, body: r.review_note ? `Sabab: ${String(r.review_note).slice(0, 200)}` : null, link: `/visits/${r.id}`, readAt: null, createdAt: iso(r.reviewed_at) });
    }
  }

  // D-121: saqlangan bildirishnomalar (`notify()` — Telegram bilan bir xil matn) + o'qilgan belgilari (`notification_reads`).
  // Hosila hodisa bilan bir xil dedupe kaliti (masalan `visit_rejected:<id>`) bo'lsa — saqlangani ko'rsatilmaydi (takror yo'q).
  const derivedIds = new Set(out.map((x) => x.id));
  const stored = rowsOf(
    await db.execute(sql`select id, kind, title, body, link, dedupe_key, created_at from notifications
      where user_id = ${actor.userId} and created_at >= ${new Date(now.getTime() - 30 * day).toISOString()}::timestamptz
      order by created_at desc limit 100`),
  );
  for (const r of stored) {
    if (r.dedupe_key && derivedIds.has(String(r.dedupe_key))) continue;
    const kind = (NOTIFICATION_KINDS as readonly string[]).includes(String(r.kind)) ? (String(r.kind) as NotificationKind) : "system";
    out.push({ id: `n:${r.id}`, kind, title: String(r.title), body: (r.body as string | null) ?? null, link: (r.link as string | null) ?? null, readAt: null, createdAt: iso(r.created_at) });
  }
  const reads = new Map(
    rowsOf(await db.execute(sql`select ref, read_at from notification_reads where user_id = ${actor.userId} and read_at >= ${new Date(now.getTime() - 120 * day).toISOString()}::timestamptz`)).map((r) => [String(r.ref), iso(r.read_at)]),
  );
  for (const x of out) if (!x.readAt && reads.has(x.id)) x.readAt = reads.get(x.id)!;

  const filtered = (q.kind ? out.filter((x) => x.kind === q.kind) : out).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  return {
    items: filtered.slice((q.page - 1) * q.size, q.page * q.size),
    total: filtered.length,
    /** Faol (hal bo'lmagan) hodisalar — hal qilingan sinxron xatolari (`readAt` = hal bo'lgan vaqt) kirmaydi. */
    unread: out.filter((x) => !x.readAt).length,
    page: q.page,
    size: q.size,
    readTracking: true as const,
  };
}

export const MarkReadInput = z.union([z.object({ ids: z.array(z.string().min(1).max(200)).min(1).max(200) }).strict(), z.object({ all: z.literal(true) }).strict()]);

/** D-121 · `POST /api/v1/notifications/read {ids}|{all:true}` — o'qilgan belgisi (faqat o'z bildirishnomalari; id'lar ro'yxatdan olinadi). */
export async function markNotificationsRead(actor: Actor, input: unknown, now = new Date()): Promise<{ marked: number }> {
  const body = parseInput(MarkReadInput, input);
  const list = await listNotifications(actor, { page: "1", size: "200" }, now);
  const own = new Set(list.items.map((x) => x.id));
  const ids = "all" in body ? [...own] : body.ids.filter((id) => own.has(id));
  if (!ids.length) return { marked: 0 };
  const values = sql.join(
    ids.map((ref) => sql`(${actor.userId}::uuid, ${ref}, ${now.toISOString()}::timestamptz)`),
    sql`, `,
  );
  await db.execute(sql`insert into notification_reads (user_id, ref, read_at) values ${values} on conflict do nothing`);
  return { marked: ids.length };
}
