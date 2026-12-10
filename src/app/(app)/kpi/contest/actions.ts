"use server";
/** `/kpi/contest` Server Actions — mantiq `@/server/kpi/manage/contest` da (D-91). Flag `contest.enabled` o'chiq bo'lsa — amal yo'q. */
import { requirePageUser } from "@/server/auth";
import { isFeatureEnabled } from "@/server/settings";
import { AppError } from "@/server/http/errors";
import { addCandidate, addMember, addNominationCriterion, advanceContest, createContest, removeMember, removeNominationCriterion, saveScore, setCandidateStatus } from "@/server/kpi/manage";
import { runAction, safeBack, str } from "@/components/kpi-admin/actions-util";

const backOf = (f: FormData) => safeBack(f.get("back"), "/kpi/contest");

async function guard() {
  const ctx = await requirePageUser("kpi.contest.read");
  return ctx;
}
async function flagOn() {
  if (!(await isFeatureEnabled("contest.enabled"))) throw new AppError("FORBIDDEN", "Tanlov bo'limi o'chirilgan (Sozlamalar → Funksiyalar)");
}

export async function createContestAction(f: FormData) {
  const ctx = await guard();
  await runAction("/kpi/contest", async () => {
    await flagOn();
    const r = await createContest(ctx, { year: str(f, "year"), title: str(f, "title"), applyDeadline: str(f, "applyDeadline"), facultyStageFrom: str(f, "facultyStageFrom"), facultyStageTo: str(f, "facultyStageTo"), universityStageFrom: str(f, "universityStageFrom"), universityStageTo: str(f, "universityStageTo") });
    return { ok: "Tanlov yaratildi (3 nominatsiya). Baholash varaqasini to'ldiring.", next: `/kpi/contest?id=${r.id}` };
  });
}

export async function advanceContestAction(f: FormData) {
  const ctx = await guard();
  await runAction(backOf(f), async () => {
    await flagOn();
    await advanceContest(ctx, str(f, "contestId"));
    return "Tanlov keyingi bosqichga o'tdi";
  });
}

export async function addCriterionAction(f: FormData) {
  const ctx = await guard();
  await runAction(backOf(f), async () => {
    await flagOn();
    await addNominationCriterion(ctx, str(f, "nominationId"), { name: str(f, "name"), max: str(f, "max") });
    return "Mezon qo'shildi";
  });
}

export async function removeCriterionAction(f: FormData) {
  const ctx = await guard();
  await runAction(backOf(f), async () => {
    await flagOn();
    await removeNominationCriterion(ctx, str(f, "nominationId"), str(f, "code"));
    return "Mezon olib tashlandi";
  });
}

export async function addMemberAction(f: FormData) {
  const ctx = await guard();
  await runAction(backOf(f), async () => {
    await flagOn();
    await addMember(ctx, str(f, "contestId"), str(f, "userId"), str(f, "kind"));
    return "A'zo qo'shildi";
  });
}

export async function removeMemberAction(f: FormData) {
  const ctx = await guard();
  await runAction(backOf(f), async () => {
    await flagOn();
    await removeMember(ctx, str(f, "contestId"), str(f, "memberId"));
    return "A'zo olib tashlandi";
  });
}

export async function addCandidateAction(f: FormData) {
  const ctx = await guard();
  await runAction(backOf(f), async () => {
    await flagOn();
    await addCandidate(ctx, str(f, "contestId"), { nominationId: str(f, "nominationId"), tutorId: str(f, "tutorId") || undefined, note: str(f, "note") });
    return "Nomzod qo'shildi";
  });
}

export async function candidateStatusAction(f: FormData) {
  const ctx = await guard();
  await runAction(backOf(f), async () => {
    await flagOn();
    await setCandidateStatus(ctx, str(f, "candidateId"), str(f, "action"));
    return "Nomzod holati yangilandi";
  });
}

/** Hakam — `contest_members` (rol emas): ruxsat servisda a'zolik bo'yicha tekshiriladi. */
export async function saveScoreAction(f: FormData) {
  const ctx = await requirePageUser();
  const scores: Record<string, unknown> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("s_") && typeof v === "string") scores[k.slice(2)] = v;
  const finalize = f.get("finalize") === "1";
  await runAction(backOf(f), async () => {
    await flagOn();
    await saveScore(ctx, str(f, "candidateId"), { scores, comment: str(f, "comment"), finalize });
    return finalize ? "Baholash yakunlandi" : "Qoralama saqlandi";
  });
}
