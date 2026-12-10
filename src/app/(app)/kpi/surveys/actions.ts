"use server";
/** `/kpi/surveys` Server Actions — mantiq `@/server/kpi/manage/surveys` da (D-91). Tyutor havolani ko'rmaydi (D-64): `surveys.manage`. */
import { requirePageUser } from "@/server/auth";
import { addQuestion, createLinks, createSurvey, deleteQuestion, revokeLink, setSurveyStatus, updateQuestion } from "@/server/kpi/manage";
import { AppError } from "@/server/http/errors";
import { appOrigin } from "@/server/security";
import { runAction, safeBack, str } from "@/components/kpi-admin/actions-util";

export async function createSurveyAction(f: FormData) {
  const ctx = await requirePageUser("surveys.manage");
  await runAction("/kpi/surveys", async () => {
    const r = await createSurvey(ctx, { title: str(f, "title"), periodId: str(f, "periodId"), opensAt: str(f, "opensAt"), closesAt: str(f, "closesAt"), minResponses: str(f, "minResponses"), minSharePct: str(f, "minSharePct") });
    return { ok: "So'rovnoma yaratildi (standart savollar bilan)", next: `/kpi/surveys/${r.id}` };
  });
}

export async function surveyStatusAction(f: FormData) {
  const ctx = await requirePageUser("surveys.manage");
  const id = str(f, "surveyId");
  await runAction(safeBack(f.get("back"), `/kpi/surveys/${id}`), async () => {
    await setSurveyStatus(ctx, id, str(f, "to"));
    return str(f, "to") === "open" ? "So'rovnoma ochildi — endi guruh havolalarini yarating" : "So'rovnoma yopildi";
  });
}

export async function addQuestionAction(f: FormData) {
  const ctx = await requirePageUser("surveys.manage");
  const id = str(f, "surveyId");
  await runAction(safeBack(f.get("back"), `/kpi/surveys/${id}`), async () => {
    await addQuestion(ctx, id, { text: str(f, "text") });
    return "Savol qo'shildi";
  });
}

export async function updateQuestionAction(f: FormData) {
  const ctx = await requirePageUser("surveys.manage");
  const id = str(f, "surveyId");
  await runAction(safeBack(f.get("back"), `/kpi/surveys/${id}`), async () => {
    await updateQuestion(ctx, id, str(f, "questionId"), { text: str(f, "text") });
    return "Savol saqlandi";
  });
}

export async function deleteQuestionAction(f: FormData) {
  const ctx = await requirePageUser("surveys.manage");
  const id = str(f, "surveyId");
  await runAction(safeBack(f.get("back"), `/kpi/surveys/${id}`), async () => {
    await deleteQuestion(ctx, id, str(f, "questionId"));
    return "Savol o'chirildi";
  });
}

export async function revokeLinkAction(f: FormData) {
  const ctx = await requirePageUser("surveys.manage");
  const id = str(f, "surveyId");
  await runAction(safeBack(f.get("back"), `/kpi/surveys/${id}?tab=links`), async () => {
    await revokeLink(ctx, id, str(f, "linkId"));
    return "Havola bekor qilindi";
  });
}

export type LinksState = { error: string | null; links: { groupName: string; tutorName: string; maxUses: number; url: string }[] } | null;

/** Token faqat shu javobda (bir marta) qaytadi — URL'ga/logga yozilmaydi. */
export async function createLinksState(_prev: LinksState, f: FormData): Promise<LinksState> {
  const ctx = await requirePageUser("surveys.manage");
  const id = str(f, "surveyId");
  const all = f.get("all") === "1";
  const groupIds = f.getAll("groupId").filter((x): x is string => typeof x === "string" && !!x);
  try {
    const created = await createLinks(ctx, id, all ? "all" : groupIds, { expiresAt: str(f, "expiresAt") });
    const origin = appOrigin() ?? "";
    return { error: null, links: created.map((c) => ({ groupName: c.groupName, tutorName: c.tutorName, maxUses: c.maxUses, url: `${origin}/s/${c.token}` })) };
  } catch (e) {
    if (e instanceof AppError) return { error: e.message, links: [] };
    throw e;
  }
}
