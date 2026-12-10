/**
 * K1 · SLA — 3 ish kuni (ARCH §8.2, D-106 B-3). Sof funksiyalar (testlanadi).
 * Asia/Tashkent (UTC+5, DST yo'q), kun oxiri 18:00, standart 6 kunlik hafta (Du–Sha), bayramlar `holidays`.
 * 18:00 dan keyin yoki dam olish kuni topshirilgan dalil — hisob keyingi ish kunidan.
 */
export type WorkCalendar = { workDays: number[]; holidays: string[] };
export const DEFAULT_CALENDAR: WorkCalendar = { workDays: [1, 2, 3, 4, 5, 6], holidays: [] };

const TZ_MS = 5 * 3600_000;
const END_HOUR = 18;

/** Toshkent sanasi `YYYY-MM-DD` va hafta kuni (0 = Yak). */
function tkParts(d: Date): { ymd: string; dow: number; hour: number; minute: number } {
  const t = new Date(d.getTime() + TZ_MS);
  return { ymd: t.toISOString().slice(0, 10), dow: t.getUTCDay(), hour: t.getUTCHours(), minute: t.getUTCMinutes() };
}

function isWorkDay(ymd: string, cal: WorkCalendar): boolean {
  const dow = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  return cal.workDays.includes(dow) && !cal.holidays.includes(ymd);
}

function nextYmd(ymd: string): string {
  return new Date(new Date(`${ymd}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
}

/** `ymd` 18:00 (Toshkent) → Date. */
function endOfWorkDay(ymd: string): Date {
  return new Date(new Date(`${ymd}T${String(END_HOUR).padStart(2, "0")}:00:00Z`).getTime() - TZ_MS);
}

/**
 * `due_at = addWorkingDays(submitted_at, n)` 18:00. Topshirilgan kun hisoblanmaydi (dushanba 17:00 → payshanba 18:00).
 * 18:00 dan keyin yoki ish kuni bo'lmagan kunda topshirilsa — boshlanish keyingi ish kuni (u ham hisoblanmaydi).
 */
export function addWorkingDays(from: Date, n: number, cal: WorkCalendar = DEFAULT_CALENDAR): Date {
  const p = tkParts(from);
  let ymd = p.ymd;
  if (!isWorkDay(ymd, cal) || p.hour >= END_HOUR) {
    do ymd = nextYmd(ymd);
    while (!isWorkDay(ymd, cal));
  }
  let count = 0;
  while (count < n) {
    ymd = nextYmd(ymd);
    if (isWorkDay(ymd, cal)) count++;
  }
  return endOfWorkDay(ymd);
}

/** Ikki vaqt orasidagi ish kunlari (taxminiy, UI uchun): `due` gacha qolgan ish kunlari soni (0 — bugun). */
export function workDaysBetween(now: Date, due: Date, cal: WorkCalendar = DEFAULT_CALENDAR): number {
  let a = tkParts(now).ymd;
  const b = tkParts(due).ymd;
  if (a >= b) return 0;
  let n = 0;
  while (a < b) {
    a = nextYmd(a);
    if (isWorkDay(a, cal)) n++;
  }
  return n;
}

export type SlaState = "overdue" | "today" | "normal";

/** §P6: o'tgan — overdue; ≤ 1 ish kuni — today (warning); aks holda normal. */
export function slaState(now: Date, due: Date | null, cal: WorkCalendar = DEFAULT_CALENDAR): SlaState | null {
  if (!due) return null;
  if (now.getTime() > due.getTime()) return "overdue";
  // oldingi ish kuni 18:00 dan keyin — oxirgi ish kuni (warning)
  let ymd = tkParts(due).ymd;
  do ymd = new Date(new Date(`${ymd}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
  while (!isWorkDay(ymd, cal));
  return now.getTime() > endOfWorkDay(ymd).getTime() ? "today" : "normal";
}

export function slaLabel(now: Date, due: Date | null, cal: WorkCalendar = DEFAULT_CALENDAR): string {
  if (!due) return "—";
  if (now.getTime() > due.getTime()) {
    const days = Math.max(1, workDaysBetween(due, now, cal));
    return `${days} kun kechikdi`;
  }
  const left = workDaysBetween(now, due, cal);
  if (left === 0) return "Bugun 18:00 gacha";
  if (left === 1) return "Ertaga 18:00 gacha";
  return `${left} ish kuni qoldi`;
}

export function parseCalendar(v: unknown): WorkCalendar {
  if (!v || typeof v !== "object") return DEFAULT_CALENDAR;
  const o = v as { workDays?: unknown; holidays?: unknown };
  const workDays = Array.isArray(o.workDays) && o.workDays.every((x) => Number.isInteger(x) && x >= 0 && x <= 6) ? (o.workDays as number[]) : DEFAULT_CALENDAR.workDays;
  const holidays = Array.isArray(o.holidays) ? o.holidays.filter((x): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)) : [];
  return { workDays, holidays };
}
