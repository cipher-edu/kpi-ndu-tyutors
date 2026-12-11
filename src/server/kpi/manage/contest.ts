/**
 * K2 · "Eng yaxshi tyutor" tanlovi (`/kpi/contest`, KP P12; 501-ilova3; D-45). Flag `contest.enabled` — sahifa darajasida.
 *  - Holat: draft → nomination (arizalar) → judging (hakamlar) → finished.
 *  - Tashkiliy guruh/hakamlar — `contest_members` (rol emas). Hakam o'z nomzodligini baholamaydi.
 *  - Hakam ballari boshqa hakamlarga yakunlanguncha ko'rinmaydi; natija — barcha hakamlar yakunlagan nomzodlar bo'yicha
 *    o'rtacha, teng ball — bir xil o'rin. KPI natijasi tanlov baliga ta'sir qilmaydi [N].
 */
import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../../../db/client";
import { contestCandidates, contestMembers, contestNominations, contestScores, contests, type ContestStatus } from "../../../db/schema/kpi-incentives";
import { tutors } from "../../../db/schema/people";
import { hasPermission } from "../../rbac";
import { audit, badTransition, conflict, fail, n, need, notFound, num, optYmd, rowsOf, text, uuid, type Actor } from "./common";

/** 3-ilova nominatsiyalari (KP P12 §6). */
export const STANDARD_NOMINATIONS = [
  { code: "promoter", name: "Eng faol targ'ibotchi tyutor" },
  { code: "reader", name: "Eng faol kitobxon tyutor" },
  { code: "initiator", name: "Eng faol tashabbuskor tyutor" },
] as const;

const NEXT: Record<ContestStatus, ContestStatus | null> = { draft: "nomination", nomination: "judging", judging: "finished", finished: null };

export async function listContests() {
  const r = rowsOf(
    await db.execute(sql`select c.*, (select count(*)::int from contest_candidates cc where cc.contest_id = c.id) as candidates,
      (select count(*)::int from contest_members m where m.contest_id = c.id and m.kind = 'jury') as jury from contests c order by c.year desc`),
  );
  return r.map((x) => ({ id: String(x.id), year: n(x.year), title: String(x.title), status: x.status as ContestStatus, candidates: n(x.candidates), jury: n(x.jury) }));
}

export async function createContest(ctx: Actor, input: { year: unknown; title: unknown; applyDeadline?: unknown; facultyStageFrom?: unknown; facultyStageTo?: unknown; universityStageFrom?: unknown; universityStageTo?: unknown }) {
  need(ctx, "kpi.contest.manage");
  const year = num(input.year, "Yil", "year", { min: 2024, max: 2100, step: 1 });
  const title = text(input.title, "Nomi", "title", { max: 160 });
  const d = (v: unknown, l: string, f: string) => optYmd(v, l, f);
  const vals = {
    applyDeadline: d(input.applyDeadline, "Ariza muddati", "applyDeadline"),
    facultyStageFrom: d(input.facultyStageFrom, "Fakultet bosqichi (dan)", "facultyStageFrom"),
    facultyStageTo: d(input.facultyStageTo, "Fakultet bosqichi (gacha)", "facultyStageTo"),
    universityStageFrom: d(input.universityStageFrom, "OTM bosqichi (dan)", "universityStageFrom"),
    universityStageTo: d(input.universityStageTo, "OTM bosqichi (gacha)", "universityStageTo"),
  };
  if (vals.facultyStageFrom && vals.facultyStageTo && vals.facultyStageTo < vals.facultyStageFrom) return fail("Fakultet bosqichi sanalari teskari", "facultyStageTo");
  if (vals.universityStageFrom && vals.universityStageTo && vals.universityStageTo < vals.universityStageFrom) return fail("OTM bosqichi sanalari teskari", "universityStageTo");
  if (vals.facultyStageTo && vals.universityStageFrom && vals.universityStageFrom < vals.facultyStageTo) return fail("OTM bosqichi fakultet bosqichidan keyin bo'lishi kerak", "universityStageFrom");
  const [ex] = await db.select({ id: contests.id }).from(contests).where(eq(contests.year, year)).limit(1);
  if (ex) return conflict(`${year}-yil tanlovi allaqachon yaratilgan`);
  const id = await db.transaction(async (tx) => {
    const [c] = await tx.insert(contests).values({ year, title, ...vals, createdBy: ctx.userId }).returning({ id: contests.id });
    await tx.insert(contestNominations).values(STANDARD_NOMINATIONS.map((x, i) => ({ contestId: c.id, code: x.code, name: x.name, criteria: [], sortOrder: i + 1 })));
    return c.id;
  });
  await audit(ctx, "kpi.contest.create", "contest", id, { year, title });
  return { id };
}

async function contestOr404(id: string) {
  const [c] = await db.select().from(contests).where(eq(contests.id, id)).limit(1);
  return c ?? notFound("Tanlov topilmadi");
}

export async function advanceContest(ctx: Actor, contestId: unknown): Promise<ContestStatus> {
  need(ctx, "kpi.contest.manage");
  const id = uuid(contestId, "Tanlov", "contestId");
  const c = await contestOr404(id);
  const to = NEXT[c.status as ContestStatus];
  if (!to) return badTransition("Tanlov yakunlangan");
  if (to === "nomination") {
    const noms = await db.select().from(contestNominations).where(eq(contestNominations.contestId, id));
    const empty = noms.filter((x) => !x.criteria.length);
    if (empty.length) return fail(`Baholash varaqasi bo'sh: ${empty.map((x) => x.name).join(", ")}`);
  }
  if (to === "judging") {
    const [j] = rowsOf<{ c: number }>(await db.execute(sql`select count(*)::int as c from contest_members where contest_id = ${id} and kind = 'jury'`));
    if (!n(j?.c)) return fail("Kamida bitta hakam qo'shing");
    const [k] = rowsOf<{ c: number }>(await db.execute(sql`select count(*)::int as c from contest_candidates where contest_id = ${id} and status in ('accepted','advanced')`));
    if (!n(k?.c)) return fail("Qabul qilingan nomzod yo'q");
  }
  if (to === "finished") {
    const res = await contestResults(id);
    if (res.pendingScores > 0) return fail(`Baholash yakunlanmagan: ${res.pendingScores} ta hakam varaqasi qolgan`);
  }
  await db.update(contests).set({ status: to, version: sql`${contests.version} + 1` }).where(eq(contests.id, id));
  await audit(ctx, "kpi.contest.status", "contest", id, { from: c.status, to });
  return to;
}

export async function addNominationCriterion(ctx: Actor, nominationId: unknown, input: { name: unknown; max: unknown }) {
  need(ctx, "kpi.contest.manage");
  const nid = uuid(nominationId, "Nominatsiya", "nominationId");
  const [nm] = await db.select().from(contestNominations).where(eq(contestNominations.id, nid)).limit(1);
  if (!nm) return notFound("Nominatsiya topilmadi");
  const c = await contestOr404(nm.contestId);
  if (c.status !== "draft") return badTransition("Baholash varaqasi faqat qoralamada o'zgaradi");
  const name = text(input.name, "Mezon nomi", "name", { max: 160 });
  const max = num(input.max, "Max ball", "max", { min: 1, max: 100, step: 0.5 });
  if (nm.criteria.length >= 15) return fail("Ko'pi bilan 15 mezon");
  let k = nm.criteria.length + 1;
  while (nm.criteria.some((x) => x.code === `c${k}`)) k++;
  await db.update(contestNominations).set({ criteria: [...nm.criteria, { code: `c${k}`, name, max }] }).where(eq(contestNominations.id, nid));
  await audit(ctx, "kpi.contest.criterion", "contest", nm.contestId, { nomination: nm.code, add: name, max });
}

export async function removeNominationCriterion(ctx: Actor, nominationId: unknown, code: unknown) {
  need(ctx, "kpi.contest.manage");
  const nid = uuid(nominationId, "Nominatsiya", "nominationId");
  const [nm] = await db.select().from(contestNominations).where(eq(contestNominations.id, nid)).limit(1);
  if (!nm) return notFound("Nominatsiya topilmadi");
  const c = await contestOr404(nm.contestId);
  if (c.status !== "draft") return badTransition("Baholash varaqasi faqat qoralamada o'zgaradi");
  await db.update(contestNominations).set({ criteria: nm.criteria.filter((x) => x.code !== code) }).where(eq(contestNominations.id, nid));
  await audit(ctx, "kpi.contest.criterion", "contest", nm.contestId, { nomination: nm.code, remove: String(code) });
}

export async function addMember(ctx: Actor, contestId: unknown, userId: unknown, kind: unknown) {
  need(ctx, "kpi.contest.manage");
  const id = uuid(contestId, "Tanlov", "contestId");
  await contestOr404(id);
  const uid = uuid(userId, "Foydalanuvchi", "userId");
  const k = kind === "jury" || kind === "organizer" ? kind : fail("A'zolik turi tanlanmagan", "kind");
  const [u] = rowsOf<{ id: string }>(await db.execute(sql`select id from users where id = ${uid} and status = 'active'`));
  if (!u) return fail("Faol foydalanuvchi topilmadi", "userId");
  await db.insert(contestMembers).values({ contestId: id, userId: uid, kind: k }).onConflictDoNothing();
  await audit(ctx, "kpi.contest.member.add", "contest", id, { userId: uid, kind: k });
}

export async function removeMember(ctx: Actor, contestId: unknown, memberId: unknown) {
  need(ctx, "kpi.contest.manage");
  const id = uuid(contestId, "Tanlov", "contestId");
  const r = await db.delete(contestMembers).where(and(eq(contestMembers.id, uuid(memberId, "A'zo", "memberId")), eq(contestMembers.contestId, id))).returning({ userId: contestMembers.userId });
  if (!r.length) return notFound("A'zo topilmadi");
  await audit(ctx, "kpi.contest.member.remove", "contest", id, { userId: r[0].userId });
}

/** Nomzod: admin ro'yxatga oladi yoki tyutor o'zi ariza beradi (`kpi.contest.apply`, faqat `nomination` bosqichida). */
export async function addCandidate(ctx: Actor, contestId: unknown, input: { nominationId: unknown; tutorId?: unknown; note?: unknown }) {
  const id = uuid(contestId, "Tanlov", "contestId");
  const c = await contestOr404(id);
  const manage = hasPermission(ctx, "kpi.contest.manage");
  if (!manage) need(ctx, "kpi.contest.apply");
  if (c.status !== "nomination" && !(manage && c.status === "draft")) return badTransition("Arizalar qabul qilinmayapti");
  if (!manage && c.applyDeadline && c.applyDeadline < new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10)) return badTransition("Ariza muddati tugagan");
  const nid = uuid(input.nominationId, "Nominatsiya", "nominationId");
  const [nm] = await db.select().from(contestNominations).where(and(eq(contestNominations.id, nid), eq(contestNominations.contestId, id))).limit(1);
  if (!nm) return fail("Nominatsiya topilmadi", "nominationId");
  const tutorId = manage ? uuid(input.tutorId, "Tyutor", "tutorId") : (ctx.tutorId ?? fail("Siz tyutor sifatida ro'yxatda yo'qsiz"));
  const [t] = await db.select({ id: tutors.id }).from(tutors).where(and(eq(tutors.id, tutorId), eq(tutors.active, true))).limit(1);
  if (!t) return fail("Faol tyutor topilmadi", "tutorId");
  const note = typeof input.note === "string" && input.note.trim() ? input.note.trim().slice(0, 500) : null;
  const r = await db
    .insert(contestCandidates)
    .values({ contestId: id, nominationId: nid, tutorId, status: manage ? "accepted" : "applied", note, createdBy: ctx.userId })
    .onConflictDoNothing()
    .returning({ id: contestCandidates.id });
  if (!r.length) return conflict("Bu tyutor shu nominatsiyada allaqachon nomzod");
  await audit(ctx, "kpi.contest.candidate.add", "contest", id, { nomination: nm.code, tutorId, self: !manage });
}

const CAND_ACTIONS = { accept: "accepted", reject: "rejected", advance: "advanced", winner: "winner" } as const;

export async function setCandidateStatus(ctx: Actor, candidateId: unknown, action: unknown) {
  need(ctx, "kpi.contest.manage");
  const cid = uuid(candidateId, "Nomzod", "candidateId");
  const to = CAND_ACTIONS[action as keyof typeof CAND_ACTIONS] ?? fail("Noma'lum amal");
  const [cand] = await db.select().from(contestCandidates).where(eq(contestCandidates.id, cid)).limit(1);
  if (!cand) return notFound("Nomzod topilmadi");
  const c = await contestOr404(cand.contestId);
  if (to === "winner" && c.status !== "finished") return badTransition("G'olib faqat tanlov yakunlangach belgilanadi");
  await db
    .update(contestCandidates)
    .set({ status: to, ...(to === "advanced" ? { stage: "university" } : {}) })
    .where(eq(contestCandidates.id, cid));
  await audit(ctx, "kpi.contest.candidate.status", "contest", cand.contestId, { candidateId: cid, from: cand.status, to });
}

/** Hakam varaqasi: saqlash yoki yakunlash (o'zgarmas). */
export async function saveScore(ctx: Actor, candidateId: unknown, input: { scores: Record<string, unknown>; comment?: unknown; finalize?: boolean }) {
  const cid = uuid(candidateId, "Nomzod", "candidateId");
  const [row] = rowsOf<{ contest_id: string; status: string; c_status: string; criteria: { code: string; name: string; max: number }[]; tutor_user: string | null }>(
    await db.execute(sql`select cc.contest_id, c.status, cc.status as c_status, nm.criteria, t.user_id as tutor_user
      from contest_candidates cc join contests c on c.id = cc.contest_id join contest_nominations nm on nm.id = cc.nomination_id
      join tutors t on t.id = cc.tutor_id where cc.id = ${cid}`),
  );
  if (!row) return notFound("Nomzod topilmadi");
  const [m] = rowsOf(await db.execute(sql`select 1 from contest_members where contest_id = ${row.contest_id} and user_id = ${ctx.userId} and kind = 'jury'`));
  if (!m) return notFound("Nomzod topilmadi");
  if (row.tutor_user && row.tutor_user === ctx.userId) return fail("O'z nomzodligingizni baholay olmaysiz");
  if (row.status !== "judging") return badTransition("Baholash bosqichi emas");
  if (row.c_status !== "accepted" && row.c_status !== "advanced") return badTransition("Nomzod baholashga qabul qilinmagan");
  const [cur] = await db.select().from(contestScores).where(and(eq(contestScores.candidateId, cid), eq(contestScores.juryUserId, ctx.userId))).limit(1);
  if (cur?.finalizedAt) return conflict("Baholash yakunlangan — o'zgartirib bo'lmaydi");
  const scores: Record<string, number> = {};
  for (const k of row.criteria) {
    const raw = input.scores[k.code];
    if (raw === undefined || raw === null || raw === "") {
      if (input.finalize) return fail(`"${k.name}" bali kiritilmagan`, k.code);
      continue;
    }
    scores[k.code] = num(raw, k.name, k.code, { min: 0, max: k.max, step: 0.5 });
  }
  const total = Math.round(Object.values(scores).reduce((s, x) => s + x, 0) * 100) / 100;
  const comment = typeof input.comment === "string" && input.comment.trim() ? input.comment.trim().slice(0, 1000) : null;
  const finalizedAt = input.finalize ? new Date() : null;
  await db
    .insert(contestScores)
    .values({ candidateId: cid, juryUserId: ctx.userId, scores, total, comment, finalizedAt })
    .onConflictDoUpdate({ target: [contestScores.candidateId, contestScores.juryUserId], set: { scores, total, comment, finalizedAt } });
  await audit(ctx, input.finalize ? "kpi.contest.score.finalize" : "kpi.contest.score.save", "contest", row.contest_id, { candidateId: cid, total });
}

export type ContestDetail = Awaited<ReturnType<typeof getContest>>;

export async function getContest(id: string, ctx: Actor) {
  const [c] = await db.select().from(contests).where(eq(contests.id, id)).limit(1);
  if (!c) return null;
  const nominations = await db.select().from(contestNominations).where(eq(contestNominations.contestId, id)).orderBy(asc(contestNominations.sortOrder));
  const members = rowsOf(await db.execute(sql`select m.id, m.user_id, m.kind, u.name from contest_members m join users u on u.id = m.user_id where m.contest_id = ${id} order by m.kind, u.name`)).map(
    (x) => ({ id: String(x.id), userId: String(x.user_id), kind: String(x.kind) as "jury" | "organizer", name: String(x.name) }),
  );
  const candidates = rowsOf(
    await db.execute(sql`select cc.id, cc.nomination_id, cc.stage, cc.status, cc.note, e.full_name, d.name->>'uz' as faculty, t.user_id as tutor_user
      from contest_candidates cc join tutors t on t.id = cc.tutor_id join employees e on e.id = t.employee_id left join departments d on d.id = t.faculty_id
      where cc.contest_id = ${id} order by e.full_name, cc.id`),
  ).map((x) => ({
    id: String(x.id),
    nominationId: String(x.nomination_id),
    stage: String(x.stage),
    status: String(x.status),
    note: (x.note as string | null) ?? null,
    fullName: String(x.full_name),
    faculty: (x.faculty as string | null) ?? null,
    tutorUserId: (x.tutor_user as string | null) ?? null,
  }));
  const isJury = members.some((m) => m.userId === ctx.userId && m.kind === "jury");
  const myScores = isJury
    ? Object.fromEntries(
        (await db.select().from(contestScores).where(eq(contestScores.juryUserId, ctx.userId))).map((s) => [s.candidateId, { scores: s.scores, total: n(s.total), comment: s.comment, finalized: !!s.finalizedAt }]),
      )
    : {};
  return {
    contest: { id: c.id, year: c.year, title: c.title, status: c.status as ContestStatus, applyDeadline: c.applyDeadline, facultyStageFrom: c.facultyStageFrom, facultyStageTo: c.facultyStageTo, universityStageFrom: c.universityStageFrom, universityStageTo: c.universityStageTo },
    nominations: nominations.map((x) => ({ id: x.id, code: x.code, name: x.name, criteria: x.criteria })),
    members,
    candidates,
    isJury,
    myScores: myScores as Record<string, { scores: Record<string, number>; total: number; comment: string | null; finalized: boolean }>,
    results: await contestResults(id),
  };
}

/** Natijalar: faqat barcha hakamlar yakunlagan nomzodlar (o'rtacha, teng — bir xil o'rin). */
export async function contestResults(contestId: string) {
  const jury = rowsOf<{ user_id: string }>(await db.execute(sql`select user_id from contest_members where contest_id = ${contestId} and kind = 'jury'`)).map((x) => String(x.user_id));
  const cands = rowsOf(
    await db.execute(sql`select cc.id, cc.nomination_id, e.full_name, t.user_id as tutor_user,
        (select json_agg(json_build_object('jury', s.jury_user_id, 'total', s.total, 'final', s.finalized_at is not null)) from contest_scores s where s.candidate_id = cc.id) as scores
      from contest_candidates cc join tutors t on t.id = cc.tutor_id join employees e on e.id = t.employee_id
      where cc.contest_id = ${contestId} and cc.status in ('accepted','advanced','winner') order by e.full_name`),
  );
  let pendingScores = 0;
  const rows = cands.map((x) => {
    const sc = ((typeof x.scores === "string" ? JSON.parse(x.scores) : x.scores) ?? []) as { jury: string; total: number; final: boolean }[];
    const eligibleJury = jury.filter((j) => j !== x.tutor_user);
    const done = eligibleJury.filter((j) => sc.some((s) => s.jury === j && s.final));
    pendingScores += eligibleJury.length - done.length;
    const complete = eligibleJury.length > 0 && done.length === eligibleJury.length;
    const totals = sc.filter((s) => s.final && eligibleJury.includes(s.jury)).map((s) => Number(s.total));
    return {
      candidateId: String(x.id),
      nominationId: String(x.nomination_id),
      fullName: String(x.full_name),
      juryDone: done.length,
      juryTotal: eligibleJury.length,
      complete,
      avg: complete ? Math.round((totals.reduce((s, v) => s + v, 0) / totals.length) * 100) / 100 : null,
      min: complete ? Math.min(...totals) : null,
      max: complete ? Math.max(...totals) : null,
      rank: null as number | null,
    };
  });
  const byNom = new Map<string, typeof rows>();
  rows.forEach((r) => byNom.set(r.nominationId, [...(byNom.get(r.nominationId) ?? []), r]));
  for (const list of byNom.values()) {
    const done = list.filter((r) => r.avg !== null).sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0));
    done.forEach((r, i) => (r.rank = i > 0 && done[i - 1].avg === r.avg ? done[i - 1].rank : i + 1));
  }
  return { rows, pendingScores, juryCount: jury.length };
}

export async function activeUsers(): Promise<{ id: string; name: string }[]> {
  return rowsOf(await db.execute(sql`select id, name from users where status = 'active' and login not like 'dev:%' order by name limit 1000`)).map((x) => ({ id: String(x.id), name: String(x.name) }));
}

export async function activeTutors(): Promise<{ id: string; name: string; faculty: string | null }[]> {
  return rowsOf(
    await db.execute(sql`select t.id, e.full_name, d.name->>'uz' as faculty from tutors t join employees e on e.id = t.employee_id left join departments d on d.id = t.faculty_id where t.active order by e.full_name, t.id`),
  ).map((x) => ({ id: String(x.id), name: String(x.full_name), faculty: (x.faculty as string | null) ?? null }));
}

/** Foydalanuvchi hakam/tashkiliy guruh a'zosi bo'lgan tanlovlar (sahifaga kirish: `kpi.contest.read` bo'lmasa ham). */
export async function memberContestIds(userId: string): Promise<string[]> {
  return rowsOf(await db.execute(sql`select distinct contest_id from contest_members where user_id = ${userId}`)).map((x) => String(x.contest_id));
}
