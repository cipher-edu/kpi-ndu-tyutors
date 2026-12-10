/**
 * K2 · Talaba anonim so'rovnomasi — login'siz `/s/[token]` (KP P14, D-37, D-105).
 * Anonimlik: ballot (`HMAC(key, "ballot:" + survey_id + ":" + qurilma kaliti)`, faqat sana) ⟂ javob (ballot_id/created_at yo'q,
 * `bucket_date` — hafta boshi). Audit yozilmaydi. Noto'g'ri/eskirgan token — bir xil "faol emas" javobi (enumeratsiya yo'q).
 * Bir ovoz (havola rejimi, KP B-6): `max_uses` + qurilma cookie — zaif, lekin v1 qarori.
 */
import "server-only";
import { and, asc, eq, isNull, lt, sql } from "drizzle-orm";
import { db } from "../../../db/client";
import { groups } from "../../../db/schema/org";
import { surveyBallots, surveyLinks, surveyQuestions, surveyResponses, surveys } from "../../../db/schema/surveys";
import { hitRateLimit } from "../../security/rate-limit";
import { todayTashkent } from "./common";
import { hmac, surveyKey, tokenHash } from "./surveys";

export const SURVEY_RATE = { name: "survey_vote:ip", windowMs: 10 * 60_000, max: 120 } as const;
const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;

export type PublicSurvey =
  | { ok: true; surveyId: string; title: string; groupName: string; questions: { code: string; text: string }[] }
  | { ok: false; reason: "inactive" | "closed" | "not_configured" };

type LinkJoin = { link: typeof surveyLinks.$inferSelect; survey: typeof surveys.$inferSelect; groupName: string };

async function findLink(token: string): Promise<LinkJoin | null> {
  if (!TOKEN_RE.test(token) || !surveyKey()) return null;
  const [r] = await db
    .select({ link: surveyLinks, survey: surveys, groupName: groups.name })
    .from(surveyLinks)
    .innerJoin(surveys, eq(surveys.id, surveyLinks.surveyId))
    .innerJoin(groups, eq(groups.id, surveyLinks.groupId))
    .where(eq(surveyLinks.tokenHash, tokenHash(token)))
    .limit(1);
  return r ?? null;
}

function linkState(r: LinkJoin | null, today: string): "ok" | "inactive" | "closed" {
  if (!r || r.link.revokedAt) return "inactive";
  if (r.survey.status !== "open") return "closed";
  if (r.survey.opensAt && today < r.survey.opensAt) return "inactive";
  if (r.survey.closesAt && today > r.survey.closesAt) return "closed";
  if (r.link.expiresAt && today > r.link.expiresAt) return "inactive";
  if (r.link.usedCount >= r.link.maxUses) return "inactive";
  return "ok";
}

export async function resolvePublicSurvey(token: string): Promise<PublicSurvey> {
  if (!surveyKey()) return { ok: false, reason: "not_configured" };
  const r = await findLink(token);
  const st = linkState(r, todayTashkent());
  if (st !== "ok" || !r) return { ok: false, reason: st === "closed" ? "closed" : "inactive" };
  const qs = await db.select({ code: surveyQuestions.code, text: surveyQuestions.text }).from(surveyQuestions).where(eq(surveyQuestions.surveyId, r.survey.id)).orderBy(asc(surveyQuestions.sortOrder));
  return { ok: true, surveyId: r.survey.id, title: r.survey.title, groupName: r.groupName, questions: qs };
}

/** Haftaning dushanbasi (Toshkent) — javob vaqti saqlanmaydi. */
export function weekBucket(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

class VoteAbort extends Error {
  constructor(readonly reason: "inactive" | "already") {
    super(reason);
  }
}

export type SubmitResult = { ok: true } | { ok: false; reason: "inactive" | "closed" | "already" | "invalid" | "rate" };

/** Ovoz: rate-limit → token → ballot (UNIQUE) → used_count++ (≤ max) → javob. Hammasi bitta tranzaksiyada. */
export async function submitPublicSurvey(token: string, deviceKey: string, rawAnswers: Record<string, unknown>, ip: string): Promise<SubmitResult> {
  if ((await hitRateLimit(SURVEY_RATE, ip || "unknown")).limited) return { ok: false, reason: "rate" };
  const r = await findLink(token);
  const today = todayTashkent();
  const st = linkState(r, today);
  if (st !== "ok" || !r) return { ok: false, reason: st === "closed" ? "closed" : "inactive" };
  const qs = await db.select({ code: surveyQuestions.code }).from(surveyQuestions).where(eq(surveyQuestions.surveyId, r.survey.id));
  const answers: Record<string, number> = {};
  for (const q of qs) {
    const v = Number(rawAnswers[q.code]);
    if (Number.isInteger(v) && v >= 1 && v <= 5) answers[q.code] = v;
  }
  if (!Object.keys(answers).length) return { ok: false, reason: "invalid" };
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(deviceKey)) return { ok: false, reason: "invalid" };
  const voterKeyHash = hmac(`ballot:${r.survey.id}:${deviceKey}`);
  try {
    await db.transaction(async (tx) => {
      const used = await tx
        .update(surveyLinks)
        .set({ usedCount: sql`${surveyLinks.usedCount} + 1` })
        .where(and(eq(surveyLinks.id, r.link.id), isNull(surveyLinks.revokedAt), lt(surveyLinks.usedCount, surveyLinks.maxUses)))
        .returning({ id: surveyLinks.id });
      if (!used.length) throw new VoteAbort("inactive");
      const ballot = await tx.insert(surveyBallots).values({ surveyId: r.survey.id, voterKeyHash, votedOn: today }).onConflictDoNothing().returning({ id: surveyBallots.id });
      if (!ballot.length) throw new VoteAbort("already");
      await tx.insert(surveyResponses).values({ surveyId: r.survey.id, tutorId: r.link.tutorId, groupId: r.link.groupId, answers, bucketDate: weekBucket(today) });
    });
    return { ok: true };
  } catch (e) {
    if (e instanceof VoteAbort) return { ok: false, reason: e.reason };
    throw e;
  }
}
