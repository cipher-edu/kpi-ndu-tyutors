/**
 * B3 · HEMIS klassifikator kodlari → nomlar va semantik kalitlar (yashash turi, ijtimoiy himoya toifasi).
 *
 * Manba — lokal `classifiers` (HEMIS `classifier-list` sinxroni). Kod qattiq yozilmaydi: semantik kalit
 * (`own_home`, `dorm`, `rent`…) avval `app_settings.<map>` (admin/B1 seed: `{ "<kod>": "<kalit>" }`) dan,
 * bo'lmasa klassifikator NOMI bo'yicha (uz/ru) aniqlanadi. Topilmagan kod → `other` / `null` (soxta toifa yo'q).
 */
import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { classifiers } from "../../db/schema/org";
import { appSettings } from "../../db/schema/settings";

export async function labelsOf(classifier: string, codes: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
  const list = [...new Set(codes.filter((c): c is string => !!c))];
  if (!list.length) return new Map();
  const rows = await db
    .select({ code: classifiers.code, name: sql<string>`coalesce(${classifiers.name}->>'uz', ${classifiers.name}->>'ru', ${classifiers.code})` })
    .from(classifiers)
    .where(and(eq(classifiers.classifier, classifier), inArray(classifiers.code, list)));
  return new Map(rows.map((r) => [r.code, r.name]));
}

/** Butun klassifikator (kod → nom). */
export async function classifierAll(classifier: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ code: classifiers.code, name: sql<string>`coalesce(${classifiers.name}->>'uz', ${classifiers.name}->>'ru', ${classifiers.code})` })
    .from(classifiers)
    .where(eq(classifiers.classifier, classifier));
  return new Map(rows.map((r) => [r.code, r.name]));
}

async function settingMap(key: string): Promise<Record<string, string>> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key)).limit(1);
  const v = row?.value;
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string"));
}

// ── Yashash turi (h_accommodation) ─────────────────────────────────────────

export const HOUSING_KEYS = ["own_home", "dorm", "rent", "relative", "other"] as const;
export type HousingKey = (typeof HOUSING_KEYS)[number];

const norm = (s: string) => s.toLowerCase().replace(/[`'ʻʼ‘’]/g, "");

export function housingKeyOfName(name: string): HousingKey {
  const n = norm(name);
  if (/ijara|аренд|съем|ijarada/.test(n)) return "rent";
  if (/turar\s*joy|yotoqxona|ttj|общежит|талабалар уйи/.test(n)) return "dorm";
  if (/qarindosh|tanish|родствен|знаком/.test(n)) return "relative";
  if (/oz uy|uyida|ota-?ona|оилас|свой|родител|doimiy/.test(n)) return "own_home";
  return "other";
}

/** `h_accommodation` kodi → semantik kalit (`app_settings.housing_map` ustun). */
export async function housingMap(): Promise<Map<string, HousingKey>> {
  const [names, override] = await Promise.all([classifierAll("h_accommodation"), settingMap("housing_map")]);
  const out = new Map<string, HousingKey>();
  for (const [code, name] of names) out.set(code, housingKeyOfName(name));
  for (const [code, key] of Object.entries(override)) if ((HOUSING_KEYS as readonly string[]).includes(key)) out.set(code, key as HousingKey);
  return out;
}

// ── Ijtimoiy himoya (h_social_category) ─────────────────────────────────────

export const SOCIAL_KEYS = ["orphan", "disabled", "no_parental_care", "military_child", "registry"] as const;
export type SocialKey = (typeof SOCIAL_KEYS)[number];

export function socialKeyOfName(name: string): SocialKey | null {
  const n = norm(name);
  if (/qaramog|попечен/.test(n)) return "no_parental_care";
  if (/yetim|сирот/.test(n)) return "orphan";
  if (/nogiron|инвалид|imkoniyati cheklangan/.test(n)) return "disabled";
  if (/harbiy|военн/.test(n)) return "military_child";
  if (/reyestr|reestr|daftar|kam taminlangan|ijtimoiy himoya|малообеспеч|реестр/.test(n)) return "registry";
  return null;
}

/** `h_social_category` kodi → semantik kalit (`app_settings.social_map` ustun). Toifasiz kodlar kiritilmaydi. */
export async function socialMap(): Promise<Map<string, SocialKey>> {
  const [names, override] = await Promise.all([classifierAll("h_social_category"), settingMap("social_map")]);
  const out = new Map<string, SocialKey>();
  for (const [code, name] of names) {
    const k = socialKeyOfName(name);
    if (k) out.set(code, k);
  }
  for (const [code, key] of Object.entries(override)) if ((SOCIAL_KEYS as readonly string[]).includes(key)) out.set(code, key as SocialKey);
  return out;
}

/** HEMIS `h_payment_form`: 11 — davlat granti, 12 — to'lov-shartnoma (nom bo'yicha zaxira tekshiruv bilan). */
export function isContractPayment(code: string | null, name?: string | null): boolean {
  return code === "12" || /shartnoma|kontrakt|контракт/i.test(name ?? "");
}

/** HEMIS `h_gender`: 11 — erkak, 12 — ayol. */
export const GENDER = { male: "11", female: "12" } as const;
