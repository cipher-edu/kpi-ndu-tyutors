/**
 * Holat → ton + yorliq — YAGONA MANBA (DESIGN §2). F2/F3 faqat `<StatusPill domain status />` ishlatadi.
 * Kalitlar — ARCHITECTURE §6 enumlari. Tonlar — D1 (DESIGN §2); yorliqlar — D2 (UX §3.7) ustun, UX'da yo'q bo'lsa DESIGN.
 * Farqlar (D1↔D2) F1.md "Ochiq masalalar"da qayd etilgan.
 */
export type Tone = "neutral" | "primary" | "accent" | "success" | "warning" | "danger" | "info" | "violet";
export type StatusDef = { tone: Tone; label: string; /** nuqta o'rnida spinner */ spin?: boolean };

const d = (tone: Tone, label: string, spin?: boolean): StatusDef => (spin ? { tone, label, spin } : { tone, label });

export const STATUS_TONES = {
  submission: {
    draft: d("neutral", "Qoralama"),
    submitted: d("info", "Yuborildi"),
    in_review: d("violet", "Ko'rib chiqilmoqda"),
    returned: d("warning", "Qaytarildi"),
    approved: d("success", "Tasdiqlandi"),
    rejected: d("danger", "Rad etildi"),
  },
  period: {
    draft: d("neutral", "Qoralama"),
    open: d("success", "Ochiq"),
    review: d("warning", "Ko'rib chiqish"),
    closed: d("info", "Yopilgan"),
    archived: d("neutral", "Arxiv"),
  },
  modelVersion: { draft: d("neutral", "Qoralama"), published: d("success", "Nashr qilingan"), archived: d("neutral", "Arxiv") },
  result: { provisional: d("warning", "Oraliq"), final: d("success", "Yakuniy") },
  flag: { proposed: d("warning", "Taklif"), confirmed: d("danger", "Tasdiqlangan"), revoked: d("neutral", "Bekor qilingan") },
  incentive: { proposed: d("warning", "Taklif"), approved: d("success", "Tasdiqlangan") },
  survey: { draft: d("neutral", "Qoralama"), open: d("success", "Ochiq"), closed: d("info", "Yopilgan") },
  contest: { draft: d("neutral", "Qoralama"), nomination: d("info", "Nominatsiya"), judging: d("violet", "Baholash"), finished: d("success", "Yakunlangan") },
  user: { pending: d("warning", "Tasdiq kutilmoqda"), active: d("success", "Faol"), blocked: d("danger", "Bloklangan") },
  sync: {
    queued: d("neutral", "Navbatda"),
    running: d("info", "Bajarilmoqda", true),
    success: d("success", "Muvaffaqiyatli"),
    partial: d("warning", "Qisman"),
    failed: d("danger", "Xato"),
    cancelled: d("neutral", "Bekor"),
  },
  job: { queued: d("neutral", "Navbatda"), running: d("info", "Bajarilmoqda", true), done: d("success", "Bajarildi"), failed: d("danger", "Xato") },
  secret: { unknown: d("neutral", "Tekshirilmagan"), ok: d("success", "Ulangan"), invalid: d("danger", "Kalit noto'g'ri"), rate_limited: d("warning", "Limitga tushdi") },
  anomalySeverity: { low: d("info", "Past"), medium: d("warning", "O'rta"), high: d("danger", "Yuqori") },
  anomaly: { open: d("danger", "Ochiq"), ack: d("warning", "Ko'rildi"), resolved: d("success", "Hal qilingan") },
  visitPush: { pending: d("neutral", "Kutilmoqda"), sent: d("success", "Yuborildi"), failed: d("danger", "Xato"), skipped: d("neutral", "O'tkazildi") },
  file: { pending: d("neutral", "Tekshirilmoqda"), clean: d("success", "Toza"), infected: d("danger", "Xavfli fayl — bloklandi"), skipped: d("neutral", "Tekshirilmadi") },
  risk: { high: d("danger", "Yuqori xavf"), medium: d("warning", "O'rta"), stable: d("success", "Barqaror") },
  sla: { ok: d("neutral", "Muddat bor"), due_soon: d("warning", "Bugun"), overdue: d("danger", "Kechikdi") },
} as const satisfies Record<string, Record<string, StatusDef>>;

export type StatusDomain = keyof typeof STATUS_TONES;
export type StatusOf<D extends StatusDomain> = keyof (typeof STATUS_TONES)[D] & string;

/** Noma'lum status (API yangi enum qo'shsa) — neutral + xom kod, UI sinmaydi. */
export function statusDef<D extends StatusDomain>(domain: D, status: string): StatusDef {
  const map = STATUS_TONES[domain] as Record<string, StatusDef>;
  return map[status] ?? { tone: "neutral", label: status };
}
