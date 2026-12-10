/**
 * K2 · Talabalar anonim so'rovnomasi — admin (`/kpi/surveys`, KP P13; 501 VII, 656 1.3; NORMATIVE §7; D-37, D-64, D-105).
 *  - Savollar [N]: odob-axloq, madaniyat, do'stona munosabat, shaxsiy sifatlar (1–5 Likert).
 *  - Havola guruh bo'yicha; token faqat yaratilganda bir marta qaytadi, DB'da `HMAC(SURVEY_HMAC_KEY, "link:" + token)`.
 *  - `max_uses ≤ guruh hajmi` (faol talabalar). Tyutor havolani ko'rmaydi (D-64) — faqat `surveys.manage`.
 *  - Natija: `respondents < min_responses` → o'rtacha ko'rsatilmaydi (k-anonimlik); alohida javob hech qachon.
 * K1 uchun: `surveyAggregates(periodId)` → dvigatel `KpiInput.survey` qiymati.
 */
import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "../../../db/client";
import { surveyLinks, surveyQuestions, surveys, type SurveyStatus } from "../../../db/schema/surveys";
import { kpiPeriods } from "../../../db/schema/kpi";
import { audit, badTransition, conflict, fail, n, need, notFound, num, optYmd, rowsOf, text, uuid, type Actor } from "./common";

/** NORMATIVE §7 / 501 §3 VII [N] savol mazmuni. Matn — admin o'zgartirishi mumkin (qoralamada). */
export const STANDARD_QUESTIONS: readonly { code: string; text: string }[] = [
  { code: "q1", text: "Tyutor talabalar bilan muomalada odob-axloq qoidalariga rioya qiladi" },
  { code: "q2", text: "Tyutorning muomala madaniyati va tashqi ko'rinishi namunali" },
  { code: "q3", text: "Tyutor talabalarga do'stona munosabatda bo'ladi, muammolarni tinglaydi" },
  { code: "q4", text: "Tyutorning shaxsiy sifatlari (adolatli, mas'uliyatli, yordamga tayyor) sizni qoniqtiradi" },
];

export function surveyKey(): string | null {
  const k = process.env.SURVEY_HMAC_KEY?.trim();
  return k && k.length >= 32 ? k : null;
}

export function hmac(data: string): string {
  const k = surveyKey();
  if (!k) throw new Error("SURVEY_HMAC_KEY o'rnatilmagan");
  return createHmac("sha256", k).update(data).digest("base64url");
}

export const tokenHash = (token: string) => hmac(`link:${token}`);

export type SurveyRow = {
  id: string;
  title: string;
  periodId: string | null;
  periodName: string | null;
  status: SurveyStatus;
  opensAt: string | null;
  closesAt: string | null;
  minResponses: number;
  minShare: number;
  questions: number;
  links: number;
  groups: number;
  respondents: number;
  maxUses: number;
  createdAt: string;
};

export async function listSurveys(): Promise<SurveyRow[]> {
  const r = rowsOf(
    await db.execute(sql`
      select s.*, p.name as period_name,
        (select count(*)::int from survey_questions q where q.survey_id = s.id) as questions,
        (select count(*)::int from survey_links l where l.survey_id = s.id and l.revoked_at is null) as links,
        (select count(distinct l.group_id)::int from survey_links l where l.survey_id = s.id and l.revoked_at is null) as groups,
        (select coalesce(sum(l.max_uses), 0)::int from survey_links l where l.survey_id = s.id and l.revoked_at is null) as max_uses,
        (select count(*)::int from survey_responses r where r.survey_id = s.id) as respondents
      from surveys s left join kpi_periods p on p.id = s.period_id
      order by s.created_at desc`),
  );
  const d = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
  return r.map((x) => ({
    id: String(x.id),
    title: String(x.title),
    periodId: (x.period_id as string | null) ?? null,
    periodName: (x.period_name as string | null) ?? null,
    status: x.status as SurveyStatus,
    opensAt: d(x.opens_at),
    closesAt: d(x.closes_at),
    minResponses: n(x.min_responses),
    minShare: n(x.min_share),
    questions: n(x.questions),
    links: n(x.links),
    groups: n(x.groups),
    respondents: n(x.respondents),
    maxUses: n(x.max_uses),
    createdAt: x.created_at instanceof Date ? x.created_at.toISOString() : String(x.created_at),
  }));
}

export async function getSurvey(id: string) {
  const row = (await listSurveys()).find((s) => s.id === id);
  if (!row) return null;
  const qs = await db.select().from(surveyQuestions).where(eq(surveyQuestions.surveyId, id)).orderBy(asc(surveyQuestions.sortOrder), asc(surveyQuestions.code));
  return { ...row, questionList: qs.map((q) => ({ id: q.id, code: q.code, text: q.text, kind: q.kind, sortOrder: q.sortOrder })) };
}

export async function createSurvey(ctx: Actor, input: { title: unknown; periodId?: unknown; opensAt?: unknown; closesAt?: unknown; minResponses?: unknown; minSharePct?: unknown }): Promise<{ id: string }> {
  need(ctx, "surveys.manage");
  const title = text(input.title, "Nomi", "title", { max: 160 });
  let periodId: string | null = null;
  if (typeof input.periodId === "string" && input.periodId) {
    const [p] = await db.select({ id: kpiPeriods.id }).from(kpiPeriods).where(and(eq(kpiPeriods.id, uuid(input.periodId, "Davr", "periodId")), isNull(kpiPeriods.deletedAt))).limit(1);
    if (!p) return fail("Davr topilmadi", "periodId");
    periodId = p.id;
  }
  const opensAt = optYmd(input.opensAt, "Ochilish", "opensAt");
  const closesAt = optYmd(input.closesAt, "Yopilish", "closesAt");
  if (opensAt && closesAt && closesAt < opensAt) return fail("Yopilish sanasi ochilishdan oldin bo'lmaydi", "closesAt");
  const minResponses = input.minResponses === undefined || input.minResponses === "" ? 5 : num(input.minResponses, "Kamida javoblar", "minResponses", { min: 1, max: 1000, step: 1 });
  const minShare = input.minSharePct === undefined || input.minSharePct === "" ? 0.3 : num(input.minSharePct, "Kamida ulush", "minSharePct", { min: 0, max: 100, step: 1 }) / 100;
  const id = await db.transaction(async (tx) => {
    const [s] = await tx.insert(surveys).values({ title, periodId, opensAt, closesAt, minResponses, minShare, createdBy: ctx.userId }).returning({ id: surveys.id });
    await tx.insert(surveyQuestions).values(STANDARD_QUESTIONS.map((q, i) => ({ surveyId: s.id, code: q.code, text: q.text, kind: "likert5", sortOrder: i + 1 })));
    return s.id;
  });
  await audit(ctx, "survey.create", "survey", id, { title, periodId, minResponses, minShare });
  return { id };
}

async function surveyOr404(id: string) {
  const [s] = await db.select().from(surveys).where(eq(surveys.id, id)).limit(1);
  return s ?? notFound("So'rovnoma topilmadi");
}

export async function addQuestion(ctx: Actor, surveyId: unknown, input: { text: unknown }): Promise<void> {
  need(ctx, "surveys.manage");
  const id = uuid(surveyId, "So'rovnoma", "surveyId");
  const s = await surveyOr404(id);
  if (s.status !== "draft") return badTransition("Savollar faqat qoralamada o'zgaradi");
  const t = text(input.text, "Savol matni", "text", { min: 5, max: 300 });
  const qs = await db.select({ code: surveyQuestions.code, sort: surveyQuestions.sortOrder }).from(surveyQuestions).where(eq(surveyQuestions.surveyId, id));
  if (qs.length >= 20) return fail("Ko'pi bilan 20 savol");
  let k = qs.length + 1;
  while (qs.some((q) => q.code === `q${k}`)) k++;
  await db.insert(surveyQuestions).values({ surveyId: id, code: `q${k}`, text: t, kind: "likert5", sortOrder: qs.reduce((m, q) => Math.max(m, q.sort), 0) + 1 });
  await audit(ctx, "survey.question.create", "survey", id, { code: `q${k}` });
}

export async function updateQuestion(ctx: Actor, surveyId: unknown, questionId: unknown, input: { text: unknown }): Promise<void> {
  need(ctx, "surveys.manage");
  const id = uuid(surveyId, "So'rovnoma", "surveyId");
  const s = await surveyOr404(id);
  if (s.status !== "draft") return badTransition("Savollar faqat qoralamada o'zgaradi");
  const t = text(input.text, "Savol matni", "text", { min: 5, max: 300 });
  const r = await db
    .update(surveyQuestions)
    .set({ text: t })
    .where(and(eq(surveyQuestions.id, uuid(questionId, "Savol", "questionId")), eq(surveyQuestions.surveyId, id)))
    .returning({ code: surveyQuestions.code });
  if (!r.length) return notFound("Savol topilmadi");
  await audit(ctx, "survey.question.update", "survey", id, { code: r[0].code });
}

export async function deleteQuestion(ctx: Actor, surveyId: unknown, questionId: unknown): Promise<void> {
  need(ctx, "surveys.manage");
  const id = uuid(surveyId, "So'rovnoma", "surveyId");
  const s = await surveyOr404(id);
  if (s.status !== "draft") return badTransition("Savollar faqat qoralamada o'zgaradi");
  const r = await db
    .delete(surveyQuestions)
    .where(and(eq(surveyQuestions.id, uuid(questionId, "Savol", "questionId")), eq(surveyQuestions.surveyId, id)))
    .returning({ code: surveyQuestions.code });
  if (!r.length) return notFound("Savol topilmadi");
  await audit(ctx, "survey.question.delete", "survey", id, { code: r[0].code });
}

export async function setSurveyStatus(ctx: Actor, surveyId: unknown, to: unknown): Promise<void> {
  need(ctx, "surveys.manage");
  const id = uuid(surveyId, "So'rovnoma", "surveyId");
  const s = await surveyOr404(id);
  const target = to === "open" ? "open" : to === "closed" ? "closed" : fail("Noma'lum holat");
  const allowed: Record<string, string[]> = { draft: ["open"], open: ["closed"], closed: ["open"] };
  if (!allowed[s.status]?.includes(target)) return badTransition(`"${s.status}" → "${target}" mumkin emas`);
  if (target === "open") {
    const [{ c }] = rowsOf<{ c: number }>(await db.execute(sql`select count(*)::int as c from survey_questions where survey_id = ${id}`));
    if (!n(c)) return fail("Kamida bitta savol kerak");
    if (!surveyKey()) return fail("Sozlanmagan: SURVEY_HMAC_KEY (server muhit o'zgaruvchisi) — anonim havolalar ishlamaydi");
  }
  await db.update(surveys).set({ status: target, version: sql`${surveys.version} + 1` }).where(eq(surveys.id, id));
  await audit(ctx, `survey.${target === "open" ? "open" : "close"}`, "survey", id, { from: s.status, to: target });
}

/* ═════════════════ Havolalar ═════════════════ */

export type LinkRow = {
  id: string;
  groupId: string;
  groupName: string;
  faculty: string | null;
  tutorName: string;
  maxUses: number;
  usedCount: number;
  groupSize: number;
  expiresAt: string | null;
  revoked: boolean;
  createdAt: string;
};

export async function listLinks(surveyId: string): Promise<LinkRow[]> {
  const r = rowsOf(
    await db.execute(sql`
      select l.*, g.name as group_name, d.name->>'uz' as faculty, e.full_name as tutor_name,
        (select count(*)::int from students st where st.group_id = l.group_id and st.hemis_active) as group_size
      from survey_links l
      join groups g on g.id = l.group_id
      left join departments d on d.id = g.faculty_id
      join tutors t on t.id = l.tutor_id join employees e on e.id = t.employee_id
      where l.survey_id = ${surveyId}
      order by (l.revoked_at is not null), g.name, l.created_at desc`),
  );
  return r.map((x) => ({
    id: String(x.id),
    groupId: String(x.group_id),
    groupName: String(x.group_name),
    faculty: (x.faculty as string | null) ?? null,
    tutorName: String(x.tutor_name),
    maxUses: n(x.max_uses),
    usedCount: n(x.used_count),
    groupSize: n(x.group_size),
    expiresAt: x.expires_at ? String(x.expires_at instanceof Date ? x.expires_at.toISOString() : x.expires_at).slice(0, 10) : null,
    revoked: x.revoked_at !== null && x.revoked_at !== undefined,
    createdAt: x.created_at instanceof Date ? x.created_at.toISOString() : String(x.created_at),
  }));
}

/** Havola uchun guruhlar: faqat bitta faol tyutori va faol talabalari bor guruhlar. */
export async function linkableGroups(): Promise<{ id: string; name: string; faculty: string | null; tutorName: string; size: number }[]> {
  const r = rowsOf(
    await db.execute(sql`
      select g.id, g.name, d.name->>'uz' as faculty, min(e.full_name) as tutor_name, count(distinct tg.tutor_id)::int as tutors,
        (select count(*)::int from students st where st.group_id = g.id and st.hemis_active) as size
      from groups g
      join tutor_groups tg on tg.group_id = g.id and tg.valid_to is null
      join tutors t on t.id = tg.tutor_id and t.active
      join employees e on e.id = t.employee_id
      left join departments d on d.id = g.faculty_id
      where g.hemis_active
      group by g.id, g.name, d.name
      having count(distinct tg.tutor_id) = 1
      order by g.name`),
  );
  return r.filter((x) => n(x.size) > 0).map((x) => ({ id: String(x.id), name: String(x.name), faculty: (x.faculty as string | null) ?? null, tutorName: String(x.tutor_name), size: n(x.size) }));
}

export type CreatedLink = { groupName: string; tutorName: string; maxUses: number; token: string };

/**
 * Guruh(lar) uchun havola yaratish. Eski faol havola bekor qilinadi ("Yangi havola" — eskisi bekor).
 * `groupIds = "all"` — havola yaratish mumkin bo'lgan barcha guruhlar. Token faqat shu javobda qaytadi.
 */
export async function createLinks(ctx: Actor, surveyId: unknown, groupIds: string[] | "all", opts: { expiresAt?: unknown } = {}): Promise<CreatedLink[]> {
  need(ctx, "surveys.manage");
  const id = uuid(surveyId, "So'rovnoma", "surveyId");
  const s = await surveyOr404(id);
  if (s.status === "closed") return badTransition("Yopilgan so'rovnomaga havola yaratilmaydi");
  if (!surveyKey()) return fail("Sozlanmagan: SURVEY_HMAC_KEY (server muhit o'zgaruvchisi)");
  const expiresAt = optYmd(opts.expiresAt, "Muddat", "expiresAt") ?? s.closesAt ?? null;
  const all = await linkableGroups();
  const want = groupIds === "all" ? all : all.filter((g) => groupIds.includes(g.id));
  if (!want.length) return fail(groupIds === "all" ? "Havola yaratish mumkin bo'lgan guruh yo'q (bitta faol tyutorli va talabali guruhlar)" : "Guruh tanlanmagan yoki unda bitta faol tyutor/talaba yo'q", "groupId");
  if (want.length > 1000) return fail("Bir martada ko'pi bilan 1000 guruh");
  const tutorOf = rowsOf<{ group_id: string; tutor_id: string }>(
    await db.execute(sql`select tg.group_id, min(tg.tutor_id::text) as tutor_id from tutor_groups tg join tutors t on t.id = tg.tutor_id and t.active where tg.valid_to is null group by tg.group_id`),
  );
  const tmap = new Map(tutorOf.map((x) => [String(x.group_id), String(x.tutor_id)]));
  const out: CreatedLink[] = [];
  await db.transaction(async (tx) => {
    for (const g of want) {
      const tutorId = tmap.get(g.id);
      if (!tutorId) continue;
      await tx.update(surveyLinks).set({ revokedAt: new Date() }).where(and(eq(surveyLinks.surveyId, id), eq(surveyLinks.groupId, g.id), isNull(surveyLinks.revokedAt)));
      const token = randomBytes(18).toString("base64url");
      await tx.insert(surveyLinks).values({ surveyId: id, groupId: g.id, tutorId, tokenHash: tokenHash(token), expiresAt, maxUses: g.size, createdBy: ctx.userId });
      out.push({ groupName: g.name, tutorName: g.tutorName, maxUses: g.size, token });
    }
  });
  await audit(ctx, "survey.links.create", "survey", id, { count: out.length });
  return out;
}

export async function revokeLink(ctx: Actor, surveyId: unknown, linkId: unknown): Promise<void> {
  need(ctx, "surveys.manage");
  const id = uuid(surveyId, "So'rovnoma", "surveyId");
  const r = await db
    .update(surveyLinks)
    .set({ revokedAt: new Date() })
    .where(and(eq(surveyLinks.id, uuid(linkId, "Havola", "linkId")), eq(surveyLinks.surveyId, id), isNull(surveyLinks.revokedAt)))
    .returning({ id: surveyLinks.id });
  if (!r.length) return conflict("Havola topilmadi yoki allaqachon bekor qilingan");
  await audit(ctx, "survey.link.revoke", "survey", id, { linkId: r[0].id });
}

/* ═════════════════ Natijalar ═════════════════ */

export type SurveyResultRow = {
  tutorId: string;
  tutorName: string;
  faculty: string | null;
  respondents: number;
  eligible: number;
  share: number | null;
  /** `null` — kam javob (k-anonimlik) */
  mean: number | null;
  sufficient: boolean;
  perQuestion: Record<string, number> | null;
};

/** Tyutor bo'yicha agregat. `eligible` — davr qatnashuvchisi qotirilgan soni, davr yo'q bo'lsa joriy biriktirilganlar. */
export async function surveyResults(surveyId: string): Promise<SurveyResultRow[]> {
  const s = await surveyOr404(surveyId);
  const r = rowsOf(
    await db.execute(sql`
      with resp as (
        select r.tutor_id, count(*)::int as respondents,
          avg((select avg(v::numeric) from jsonb_each_text(r.answers) as a(k, v))) as mean
        from survey_responses r where r.survey_id = ${surveyId} group by r.tutor_id
      ), tut as (
        select distinct tutor_id from survey_links where survey_id = ${surveyId}
      )
      select t.id, e.full_name, d.name->>'uz' as faculty, coalesce(resp.respondents, 0) as respondents, resp.mean,
        ${s.periodId ? sql`coalesce((select kp.student_count from kpi_participants kp where kp.period_id = ${s.periodId} and kp.tutor_id = t.id), (select count(*)::int from tutor_students ts where ts.tutor_id = t.id and ts.valid_to is null))` : sql`(select count(*)::int from tutor_students ts where ts.tutor_id = t.id and ts.valid_to is null)`} as eligible
      from tut join tutors t on t.id = tut.tutor_id join employees e on e.id = t.employee_id
      left join departments d on d.id = t.faculty_id
      left join resp on resp.tutor_id = t.id
      order by e.full_name, t.id`),
  );
  const perQ = rowsOf<{ tutor_id: string; k: string; m: string }>(
    await db.execute(sql`select r.tutor_id, a.k, avg(a.v::numeric) as m from survey_responses r, jsonb_each_text(r.answers) as a(k, v) where r.survey_id = ${surveyId} group by r.tutor_id, a.k`),
  );
  return r.map((x) => {
    const respondents = n(x.respondents);
    const eligible = n(x.eligible);
    const share = eligible > 0 ? respondents / eligible : null;
    const visible = respondents >= s.minResponses;
    const sufficient = visible && share !== null && share >= n(s.minShare);
    const mean = visible && x.mean !== null ? Math.round(Number(x.mean) * 100) / 100 : null;
    const pq = visible ? Object.fromEntries(perQ.filter((q) => q.tutor_id === x.id).map((q) => [q.k, Math.round(Number(q.m) * 100) / 100])) : null;
    return { tutorId: String(x.id), tutorName: String(x.full_name), faculty: (x.faculty as string | null) ?? null, respondents, eligible, share, mean, sufficient, perQuestion: pq };
  });
}

/**
 * K1 shartnomasi: davrga biriktirilgan (draft emas) so'rovnomalar bo'yicha tyutor agregati → `KpiInput.survey[<mezon kodi>]`.
 * `mean` — barcha Likert javoblari o'rtachasi (1–5). Bir necha so'rovnoma bo'lsa — yig'indi (respondentlar) va tortilgan o'rtacha.
 * Dvigatel `minRespondents`/`minShare` ni o'zi qo'llaydi.
 */
export async function surveyAggregates(periodId: string): Promise<Record<string, { respondents: number; eligible: number; mean: number | null }>> {
  const r = rowsOf<{ tutor_id: string; respondents: number; mean: string | null; eligible: number | null }>(
    await db.execute(sql`
      select r.tutor_id, count(*)::int as respondents,
        avg((select avg(v::numeric) from jsonb_each_text(r.answers) as a(k, v))) as mean,
        (select kp.student_count from kpi_participants kp where kp.period_id = ${periodId} and kp.tutor_id = r.tutor_id) as eligible
      from survey_responses r join surveys s on s.id = r.survey_id
      where s.period_id = ${periodId} and s.status <> 'draft'
      group by r.tutor_id`),
  );
  return Object.fromEntries(r.map((x) => [x.tutor_id, { respondents: n(x.respondents), eligible: n(x.eligible), mean: x.mean === null ? null : Math.round(Number(x.mean) * 10000) / 10000 }]));
}

export async function periodOptions(): Promise<{ id: string; name: string }[]> {
  return db.select({ id: kpiPeriods.id, name: kpiPeriods.name }).from(kpiPeriods).where(isNull(kpiPeriods.deletedAt)).orderBy(desc(kpiPeriods.startsOn));
}
