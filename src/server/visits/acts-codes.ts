/**
 * D-127 · Akt raqamidagi fakultet qisqa kodi (`2026/TAR/0001`): `app_settings['visits.act_codes'] = { codes: { <facultyId>: "TAR" } }`.
 * Admin Sozlamalar → "Hisobot rekvizitlari" sahifasida tahrirlaydi (`settings.manage`, audit). Belgilanmagan fakultet — nomdan
 * avtomatik (`assignShortCodes`: 2–4 lotin harf, unikal; fakultet avval ishlatgan qisqa kod saqlanadi; boshqa fakultet aktlarida
 * ishlatilgan bo'lak band). Mavjud akt raqamlari O'ZGARMAYDI — kod faqat yangi aktlarga ta'sir qiladi.
 */
import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { appSettings } from "../../db/schema/settings";
import { ForbiddenError, ValidationError } from "../http/errors";
import { audit, type Actor, type RequestMeta } from "../http/service";
import { hasPermission } from "../rbac";
import { assignShortCodes, SHORT_CODE_RE, type FacultyForCode } from "./act-code";

export const ACT_CODES_KEY = "visits.act_codes";

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []) as Row[];

export type FacultyActCode = {
  id: string;
  name: string;
  code: string | null;
  auto: boolean;
  explicit: string | null;
  actCount: number;
};

async function explicitCodes(): Promise<Record<string, string>> {
  const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, ACT_CODES_KEY)).limit(1);
  const codes = (r?.value as { codes?: unknown } | undefined)?.codes;
  if (!codes || typeof codes !== "object") return {};
  return Object.fromEntries(Object.entries(codes as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string" && SHORT_CODE_RE.test(e[1])));
}

/** Barcha fakultetlar (HEMIS `departments.kind='faculty'` + aktlari bor fakultetlar) va ularning joriy kodi. */
export async function listFacultyActCodes(): Promise<FacultyActCode[]> {
  const [fac, used, explicit] = await Promise.all([
    db.execute(sql`select d.id, coalesce(d.name->>'uz', d.code, '') nm from departments d
      where (d.kind = 'faculty' and d.active) or exists (select 1 from visit_acts a where a.faculty_id = d.id) order by 2`),
    db.execute(sql`select faculty_id, faculty_part, count(*)::int n, max(created_at) at from visit_acts group by 1, 2 order by at desc`),
    explicitCodes(),
  ]);
  const usedRows = rowsOf(used);
  const reserved = new Map<string, string>();
  const byFac = new Map<string, string[]>();
  const counts = new Map<string, number>();
  for (const u of usedRows) {
    const f = (u.faculty_id as string | null) ?? "";
    const p = String(u.faculty_part);
    if (!reserved.has(p)) reserved.set(p, f);
    byFac.set(f, [...(byFac.get(f) ?? []), p]);
    counts.set(f, (counts.get(f) ?? 0) + Number(u.n));
  }
  const list: FacultyForCode[] = rowsOf(fac).map((r) => ({
    id: String(r.id),
    name: String(r.nm),
    used: byFac.get(String(r.id)) ?? [],
  }));
  const assigned = assignShortCodes(list, explicit, reserved);
  return list.map((f) => {
    const a = assigned.get(f.id);
    return {
      id: f.id,
      name: f.name,
      code: a?.code ?? null,
      auto: a?.auto ?? true,
      explicit: explicit[f.id] ?? null,
      actCount: counts.get(f.id) ?? 0,
    };
  });
}

/** Yangi akt uchun fakultet bo'lagi (yo'q → null — chaqiruvchi eski `facultyCodePart` zaxirasini ishlatadi). */
export async function actPartForFaculty(facultyId: string | null): Promise<string | null> {
  if (!facultyId) return null;
  return (await listFacultyActCodes()).find((f) => f.id === facultyId)?.code ?? null;
}

/** Admin xaritasini saqlash: bo'sh qiymat — avtomatik. Shakl 2–4 lotin harf, takrorlanmas, boshqa fakultet aktlarida ishlatilmagan. */
export async function saveFacultyActCodes(actor: Actor, input: Record<string, string>, meta: RequestMeta = {}): Promise<Record<string, string>> {
  if (!hasPermission(actor, "settings.manage")) throw new ForbiddenError("Akt kodlarini o'zgartirish huquqi yo'q");
  const current = await listFacultyActCodes();
  const known = new Set(current.map((f) => f.id));
  const codes: Record<string, string> = {};
  const fields: Record<string, string> = {};
  const seen = new Map<string, string>();
  for (const [id, raw] of Object.entries(input)) {
    if (!known.has(id)) continue;
    const c = raw.trim().toUpperCase();
    if (!c) continue;
    if (!SHORT_CODE_RE.test(c)) {
      fields[id] = "Kod 2–4 lotin harf bo'lsin (masalan TAR)";
      continue;
    }
    if (seen.has(c)) {
      fields[id] = `"${c}" boshqa fakultetga berilgan`;
      continue;
    }
    seen.set(c, id);
    codes[id] = c;
  }
  if (!Object.keys(fields).length) {
    const usedBy = rowsOf(await db.execute(sql`select distinct faculty_part, faculty_id from visit_acts`));
    for (const [id, c] of Object.entries(codes)) {
      const other = usedBy.find((u) => u.faculty_part === c && (u.faculty_id as string | null) !== id);
      if (other) fields[id] = `"${c}" boshqa fakultet aktlarida ishlatilgan`;
    }
  }
  if (Object.keys(fields).length) {
    const name = (id: string) => current.find((f) => f.id === id)?.name ?? id;
    const [id, msg] = Object.entries(fields)[0];
    throw new ValidationError(`${name(id)}: ${msg}`, fields);
  }
  const before = await explicitCodes();
  await db
    .insert(appSettings)
    .values({ key: ACT_CODES_KEY, value: { codes }, updatedBy: actor.userId })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: { codes }, updatedBy: actor.userId, updatedAt: new Date() },
    });
  await audit(
    actor,
    {
      action: "settings.act_codes.update",
      entity: "app_settings",
      entityId: ACT_CODES_KEY,
      before: { codes: before },
      after: { codes },
    },
    meta,
  );
  return codes;
}
