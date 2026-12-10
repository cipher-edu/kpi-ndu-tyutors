/**
 * B3 · Minimal 5 maydonli cron (daqiqa soat kun oy hafta_kuni) — tashqi paketsiz (`cron-parser` o'rnatilmagan).
 * Qo'llab-quvvatlanadi: `*`, `5`, `1,2`, `1-5`, `*\/15`, `8-18/2`; hafta kuni 0–7 (0 va 7 = yakshanba).
 * Mintaqa — IANA (standart `Asia/Tashkent`, §10.2). Sof funksiyalar.
 */

export type CronSpec = {
  minute: ReadonlySet<number>;
  hour: ReadonlySet<number>;
  dayOfMonth: ReadonlySet<number>;
  month: ReadonlySet<number>;
  dayOfWeek: ReadonlySet<number>;
  /** Standart cron qoidasi: kun va hafta kuni ikkalasi cheklangan bo'lsa — YOKI. */
  domRestricted: boolean;
  dowRestricted: boolean;
};

const RANGES: Array<[number, number]> = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

function parseField(field: string, [lo, hi]: [number, number], name: string): Set<number> {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const m = /^(\*|\d{1,2}(?:-\d{1,2})?)(?:\/(\d{1,2}))?$/.exec(part);
    if (!m) throw new Error(`cron: invalid ${name} field "${field}"`);
    const step = m[2] ? Number(m[2]) : 1;
    if (step < 1) throw new Error(`cron: invalid step in ${name}`);
    let from = lo;
    let to = hi;
    if (m[1] !== "*") {
      const [a, b] = m[1].split("-").map(Number);
      from = a;
      to = b ?? (m[2] ? hi : a);
    }
    if (from < lo || to > hi || from > to) throw new Error(`cron: ${name} out of range "${part}"`);
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return out;
}

export function parseCron(expr: string): CronSpec {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw new Error(`cron: expected 5 fields, got ${parts.length}`);
  const [mi, h, dom, mon, dow] = parts;
  const dowSet = parseField(dow, RANGES[4], "dayOfWeek");
  if (dowSet.has(7)) {
    dowSet.delete(7);
    dowSet.add(0);
  }
  return {
    minute: parseField(mi, RANGES[0], "minute"),
    hour: parseField(h, RANGES[1], "hour"),
    dayOfMonth: parseField(dom, RANGES[2], "dayOfMonth"),
    month: parseField(mon, RANGES[3], "month"),
    dayOfWeek: dowSet,
    domRestricted: dom !== "*",
    dowRestricted: dow !== "*",
  };
}

export type ZonedParts = { year: number; month: number; day: number; hour: number; minute: number; weekday: number };

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const fmtCache = new Map<string, Intl.DateTimeFormat>();

/** Sananing berilgan mintaqadagi qismlari. */
export function zonedParts(date: Date, timeZone: string): ZonedParts {
  let fmt = fmtCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      weekday: "short",
    });
    fmtCache.set(timeZone, fmt);
  }
  const p: Record<string, string> = {};
  for (const x of fmt.formatToParts(date)) p[x.type] = x.value;
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    weekday: WEEKDAYS[p.weekday] ?? 0,
  };
}

export function cronMatches(spec: CronSpec | string, date: Date, timeZone = "Asia/Tashkent"): boolean {
  const s = typeof spec === "string" ? parseCron(spec) : spec;
  const z = zonedParts(date, timeZone);
  if (!s.minute.has(z.minute) || !s.hour.has(z.hour) || !s.month.has(z.month)) return false;
  const domOk = s.dayOfMonth.has(z.day);
  const dowOk = s.dayOfWeek.has(z.weekday);
  if (s.domRestricted && s.dowRestricted) return domOk || dowOk;
  return domOk && dowOk;
}

/** Daqiqa kaliti (mintaqada): `2027-01-12T04:00` — bir daqiqada ikki marta ishga tushirmaslik uchun. */
export function minuteKey(date: Date, timeZone = "Asia/Tashkent"): string {
  const z = zonedParts(date, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${z.year}-${pad(z.month)}-${pad(z.day)}T${pad(z.hour)}:${pad(z.minute)}`;
}
