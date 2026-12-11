/**
 * D-122 · Rasmiy (vazirlik shaklidagi) hisobotlar rekvizitlari — `app_settings['reports.official']`:
 * universitet nomi va imzo joylari (lavozim + F.I.O.). Sozlamalar → "Hisobot rekvizitlari" sahifasida tahrirlanadi
 * (`settings.manage`), har o'zgarish — audit. Qiymat yo'q/buzilgan → standart (soxta F.I.O. yo'q — bo'sh chiziq).
 */
import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { appSettings } from "../../db/schema/settings";
import { ForbiddenError, ValidationError } from "../http/errors";
import { audit, type Actor, type RequestMeta } from "../http/service";
import { hasPermission } from "../rbac";

export const OFFICIAL_SETTINGS_KEY = "reports.official";

const Signer = z
  .object({
    position: z.string().trim().min(2, "Lavozim nomi kamida 2 belgi").max(160, "Ko'pi bilan 160 belgi"),
    name: z.string().trim().max(120, "Ko'pi bilan 120 belgi").default(""),
  })
  .strict();

export const OfficialSettingsInput = z
  .object({
    university: z.string().trim().min(3, "Kamida 3 belgi").max(200, "Ko'pi bilan 200 belgi"),
    signers: z.array(Signer).min(1, "Kamida bitta imzo joyi").max(4, "Ko'pi bilan 4 ta imzo joyi"),
  })
  .strict();
export type OfficialSettings = z.infer<typeof OfficialSettingsInput>;

export const OFFICIAL_DEFAULTS: OfficialSettings = {
  university: "Navoiy davlat universiteti",
  signers: [
    { position: "Tyutorlar bo'limi boshlig'i", name: "" },
    { position: "Prorektor", name: "" },
  ],
};

/** Saqlangan qiymat → toza sozlama (buzilgan bo'lsa standart). Sof funksiya (test). */
export function normalizeOfficialSettings(raw: unknown): OfficialSettings {
  const p = OfficialSettingsInput.safeParse(raw);
  return p.success ? p.data : OFFICIAL_DEFAULTS;
}

let cache: { v: OfficialSettings; at: number } | null = null;

export async function getOfficialSettings(): Promise<OfficialSettings> {
  if (cache && Date.now() - cache.at < 30_000) return cache.v;
  let v = OFFICIAL_DEFAULTS;
  try {
    const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, OFFICIAL_SETTINGS_KEY)).limit(1);
    if (r) v = normalizeOfficialSettings(r.value);
  } catch {
    v = OFFICIAL_DEFAULTS;
  }
  cache = { v, at: Date.now() };
  return v;
}

export function clearOfficialSettingsCache(): void {
  cache = null;
}

export async function saveOfficialSettings(actor: Actor, input: unknown, meta: RequestMeta = {}): Promise<OfficialSettings> {
  if (!hasPermission(actor, "settings.manage")) throw new ForbiddenError("Hisobot rekvizitlarini o'zgartirish huquqi yo'q");
  const p = OfficialSettingsInput.safeParse(input);
  if (!p.success) {
    const fields: Record<string, string> = {};
    for (const i of p.error.issues) fields[i.path.join(".")] ??= i.message;
    throw new ValidationError(Object.values(fields)[0] ?? "Maydonlarni tekshiring", fields);
  }
  const before = await getOfficialSettings();
  await db
    .insert(appSettings)
    .values({ key: OFFICIAL_SETTINGS_KEY, value: p.data, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: p.data, updatedBy: actor.userId, updatedAt: new Date() } });
  clearOfficialSettingsCache();
  await audit(actor, { action: "settings.reports_official.update", entity: "app_settings", entityId: OFFICIAL_SETTINGS_KEY, before, after: p.data }, meta);
  return p.data;
}
