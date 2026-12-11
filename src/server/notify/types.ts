/**
 * D-121 · Bildirishnoma turlari (yagona ro'yxat) va matn shablonlari — sof modul (DB'siz).
 * PII minimal: faqat ism va sonlar; pasport, telefon, manzil, PINFL HECH QACHON (payload'da bo'lsa ham shablon ishlatmaydi).
 */
import type { Role } from "../../db/schema/auth";

export const NOTIFY_TYPES = [
  "tutor.absent_daily",
  "tutor.visits_weekly",
  "tutor.kpi_deadline",
  "visit.approved",
  "visit.rejected",
  "kpi.returned",
  "kpi.appeal_decided",
  "dean.daily_digest",
  "leadership.weekly_digest",
  "monitoring.alert",
  "student.risk_red",
] as const;
export type NotifyType = (typeof NOTIFY_TYPES)[number];

/** Inbox UI guruhi (`NotificationKind`, `components/shell/notifications/types.ts` bilan bir xil). */
export type InboxKind = "attendance" | "visit" | "period" | "returned" | "digest" | "monitoring";

export type NotifyTypeMeta = { label: string; description: string; roles: readonly Role[]; kind: InboxKind; urgent?: boolean };

export const NOTIFY_TYPE_META: Record<NotifyType, NotifyTypeMeta> = {
  "tutor.absent_daily": { label: "Kunlik davomat", description: "Tungi sinxrondan keyin: guruhlaringizda oxirgi kunda darsga kelmaganlar soni.", roles: ["tutor"], kind: "attendance" },
  "tutor.visits_weekly": { label: "Haftalik tashrif eslatmasi", description: "Joriy chorakda hali borilmagan (norma bajarilmagan) talabalar soni — har dushanba.", roles: ["tutor"], kind: "visit" },
  "tutor.kpi_deadline": { label: "KPI dalil muddati", description: "Dalil topshirish muddati tugashiga 3 kun qolganda.", roles: ["tutor"], kind: "period" },
  "visit.approved": { label: "Tashrif qabul qilindi", description: "Tashrifingiz qabul qilinganda.", roles: ["tutor"], kind: "visit" },
  "visit.rejected": { label: "Tashrif rad etildi", description: "Tashrifingiz rad etilganda (sabab bilan).", roles: ["tutor"], kind: "visit" },
  "kpi.returned": { label: "Dalil qaytarildi", description: "KPI dalilingiz tuzatish uchun qaytarilganda.", roles: ["tutor"], kind: "returned" },
  "kpi.appeal_decided": { label: "E'tiroz natijasi", description: "Yakuniy KPI natijasiga bergan e'tirozingiz ko'rib chiqilganda.", roles: ["tutor"], kind: "returned" },
  "dean.daily_digest": { label: "Fakultet kunlik xulosasi", description: "Fakultet bo'yicha qisqa kunlik xulosa (davomat, tashriflar, navbat).", roles: ["dean"], kind: "digest" },
  "leadership.weekly_digest": { label: "Haftalik xulosa", description: "Universitet bo'yicha haftalik qisqa xulosa.", roles: ["leadership"], kind: "digest" },
  "student.risk_red": { label: "Xavfli talabalar (qizil zona)", description: "Tungi hisobdan keyin: talabangiz xavf balli bo'yicha qizil zonaga o'tganda.", roles: ["tutor"], kind: "attendance" },
  "monitoring.alert": { label: "Monitoring ogohlantirishlari", description: "Sinxron xatosi, HEMIS 401/403, disk/yuklash, /api/health, 5xx.", roles: ["superadmin"], kind: "monitoring", urgent: true },
};

export function isNotifyType(v: unknown): v is NotifyType {
  return typeof v === "string" && (NOTIFY_TYPES as readonly string[]).includes(v);
}

/** Foydalanuvchi rollari bo'yicha unga tegishli turlar (profil sahifasidagi kalitlar). */
export function typesForRoles(roles: readonly Role[]): NotifyType[] {
  return NOTIFY_TYPES.filter((t) => NOTIFY_TYPE_META[t].roles.some((r) => roles.includes(r)));
}

export type Rendered = { title: string; body: string | null; link: string | null; dedupeKey: string | null };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0);
const str = (v: unknown, max = 120) => (typeof v === "string" ? v.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, max) : "");
const uuidOk = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

/** `YYYY-MM-DD` → `DD.MM.YYYY`. */
export function uzDate(v: unknown): string {
  const s = str(v, 30);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return "";
  const t = new Date(d.getTime() + 5 * 3600_000).toISOString();
  return `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;
}

/**
 * Payload → sarlavha/matn/havola. Noma'lum maydonlar e'tiborsiz (PII o'tib ketmaydi).
 * `dedupeKey` — payload'da berilsa o'shani, aks holda tur bo'yicha.
 */
export function renderNotification(type: NotifyType, p: Record<string, unknown>): Rendered {
  const dk = str(p.dedupeKey, 200) || null;
  switch (type) {
    case "tutor.absent_daily": {
      const n = num(p.count);
      const day = uzDate(p.day);
      const parts = [p.excused !== undefined ? `sababli ${num(p.excused)}` : "", p.unexcused !== undefined ? `sababsiz ${num(p.unexcused)}` : ""].filter(Boolean);
      return {
        title: `Bugun ${n} talabangiz darsga kelmadi`,
        body: `${day ? `${day} holatiga` : "Oxirgi kun"}: guruhlaringizda ${n} ta darsga kelmaslik qayd etildi${parts.length ? ` (${parts.join(", ")})` : ""}.`,
        link: "/me/students",
        dedupeKey: dk ?? `absent:${str(p.day, 10)}`,
      };
    }
    case "tutor.visits_weekly": {
      const n = num(p.count);
      const by = p.basis === "norm" ? "norma bo'yicha" : "kamida 1 tashrif";
      return {
        title: `Chorakda hali borilmagan talabalar: ${n}`,
        body: `${str(p.period, 80) || "Joriy chorak"} (${by}). Jami talabalar: ${num(p.total)}.`,
        link: "/visits",
        dedupeKey: dk ?? `visits_week:${str(p.week, 12)}`,
      };
    }
    case "tutor.kpi_deadline": {
      const n = num(p.count);
      return {
        title: `KPI dalil muddati ${num(p.days) || 3} kunda tugaydi`,
        body: `${str(p.period, 80) || "Joriy davr"}: topshirish muddati ${uzDate(p.deadline)}. ${n ? `Topshirilmagan/qaytarilgan dalillar: ${n}.` : "Dalillaringizni tekshiring."}`,
        link: "/kpi/my",
        dedupeKey: dk ?? `kpi_deadline:${str(p.periodId, 40)}`,
      };
    }
    case "visit.approved":
    case "visit.rejected": {
      const ok = type === "visit.approved";
      const who = str(p.studentName, 80);
      const day = uzDate(p.visitedAt);
      const reason = ok ? "" : str(p.reason, 200);
      return {
        title: ok ? "Tashrifingiz qabul qilindi" : "Tashrifingiz rad etildi",
        body: [who ? `Talaba: ${who}` : "", day ? `sana: ${day}` : "", reason ? `Sabab: ${reason}` : ""].filter(Boolean).join(". ") || null,
        link: uuidOk(p.visitId) ? `/visits/${String(p.visitId)}` : "/visits",
        dedupeKey: dk ?? (uuidOk(p.visitId) ? `${ok ? "visit_approved" : "visit_rejected"}:${String(p.visitId)}` : null),
      };
    }
    case "kpi.returned": {
      const crit = str(p.criterion, 120);
      const note = str(p.note, 200);
      return {
        title: "KPI dalilingiz qaytarildi",
        body: [crit ? `Mezon: ${crit}` : "", note ? `Izoh: ${note}` : ""].filter(Boolean).join(". ") || "Tuzatib qayta topshiring.",
        link: uuidOk(p.submissionId) ? `/kpi/my?submission=${String(p.submissionId)}` : "/kpi/my",
        dedupeKey: dk ?? (uuidOk(p.submissionId) ? `kpi_returned:${String(p.submissionId)}:${num(p.attempt)}` : null),
      };
    }
    case "kpi.appeal_decided": {
      const crit = str(p.criterion, 120);
      const okd = p.decision === "approve";
      const reason = str(p.reason, 200);
      return {
        title: okd ? "E'tirozingiz qanoatlantirildi" : "E'tirozingiz rad etildi",
        body: [crit ? `Mezon: ${crit}` : "", okd && p.score != null ? `Yangi ball: ${String(p.score)}` : "", reason ? `Sabab: ${reason}` : ""].filter(Boolean).join(". ") || null,
        link: "/kpi/my?tab=history",
        dedupeKey: dk ?? (uuidOk(p.submissionId) ? `kpi_appeal:${String(p.submissionId)}` : null),
      };
    }
    case "dean.daily_digest": {
      const lines = [
        `Davomat (${uzDate(p.day) || "oxirgi kun"}): darsga kelmaslik ${num(p.absent)}`,
        `Tashriflar (kecha): ${num(p.visits)}`,
        `Tasdiqlash kutayotgan tashriflar: ${num(p.pendingVisits)}`,
        `Ko'rib chiqish kutayotgan KPI dalillari: ${num(p.pendingKpi)}`,
      ];
      return { title: `${str(p.faculty, 120) || "Fakultet"}: kunlik xulosa`, body: lines.join("\n"), link: "/dashboard/overview", dedupeKey: dk ?? `dean_daily:${str(p.facultyId, 40)}:${str(p.day, 10)}` };
    }
    case "leadership.weekly_digest": {
      const lines = [
        `Faol talabalar: ${num(p.students)}, tyutorlar: ${num(p.tutors)}`,
        `Hafta tashriflari: ${num(p.visits)} (qabul qilingan ${num(p.approved)}, rad ${num(p.rejected)})`,
        `Tyutorsiz talabalar: ${num(p.unassigned)}`,
        `Ko'rib chiqish kutayotgan KPI dalillari: ${num(p.pendingKpi)}`,
      ];
      return { title: `Haftalik xulosa (${str(p.week, 12)})`, body: lines.join("\n"), link: "/dashboard/overview", dedupeKey: dk ?? `lead_week:${str(p.week, 12)}` };
    }
    case "student.risk_red": {
      const n = num(p.count);
      const names = Array.isArray(p.names) ? p.names.map((x) => str(x, 80)).filter(Boolean).slice(0, 5) : [];
      return {
        title: `${n} ta talabangiz qizil (yuqori xavf) zonaga o'tdi`,
        body: names.length ? `${names.join(", ")}${n > names.length ? ` va yana ${n - names.length} ta` : ""}. Omillar talaba kartasida.` : "Omillar talaba kartasida.",
        link: "/students?risk=red&sort=risk_desc",
        dedupeKey: dk ?? `risk_red:${str(p.day, 10)}`,
      };
    }
    case "monitoring.alert": {
      return { title: str(p.title, 160) || "Monitoring ogohlantirishi", body: str(p.body, 400) || null, link: "/settings/monitoring", dedupeKey: dk };
    }
  }
}

/** Telegram matni (oddiy matn, parse_mode yo'q). */
export function telegramText(r: Rendered, appOrigin?: string | null): string {
  const link = r.link && appOrigin ? `\n${appOrigin.replace(/\/$/, "")}${r.link}` : "";
  return `${r.title}${r.body ? `\n${r.body}` : ""}${link}`.slice(0, 3500);
}
