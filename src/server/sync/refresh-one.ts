/**
 * H1 — bitta talaba / tyutor ma'lumotini istalgan vaqt HEMIS'dan yangilash (profil sahifasidagi "HEMIS'dan yangilash").
 *
 * Faqat direktor tasdiqlagan filtrlar (2026-12 probe), BARCHA so'rovlar `createHemisDataSource` → `hemisFetch` (limitator) orqali:
 *  - talaba: `student-list?search=<student_id_number>` (1 so'rov) → `students` (B1 `toRow`, PINFL faqat HMAC);
 *            `contract-list?_student=<hemis_id>` → `student_contracts`; `attendance-list?_student=<hemis_id>` → darslar keshi
 *            (`lesson-absences`) tozalanib qayta to'ldiriladi. `student-gpa-list` / `student-absence-count-list` bitta talaba
 *            bo'yicha filtrlanmaydi — CHAQIRILMAYDI.
 *  - tyutor: `employee-list?type=tutor&search=<F.I.O.>` (1 so'rov); topilmasa — `employee-list?type=tutor` sahifalab (≤ 15 sahifa)
 *            → `tutorGroups[]` → `tutor_groups (source=hemis_tutor_api)` + guruh talabalari → `tutor_students` (`applyTutorApiGroups`).
 *
 * Cheklov: bitta obyekt uchun 60 s ichida qayta yangilash yo'q (audit_log `hemis.refresh` bo'yicha, jarayonlararo) + jarayon ichida
 * parallel bosishga qarshi qulf. Har urinish (muvaffaqiyatli yoki yo'q) auditga yoziladi — PII'siz (faqat sonlar va kodlar).
 */
import "server-only";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { auditLog } from "../../db/schema/auth";
import { studentContracts } from "../../db/schema/academic";
import { groups } from "../../db/schema/org";
import { employees, tutors } from "../../db/schema/people";
import { students } from "../../db/schema/students";
import { isHemisError } from "../hemis/http";
import { audit, type Actor } from "../http/service";
import { applyTutorApiGroups } from "../org/tutor-link";
import { clearLessonAbsences, getLessonAbsences } from "../students/lesson-absences";
import { excludedSet, loadDeptIndex } from "./engine";
import { educationYearCode } from "./resources/_common";
import { CONTRACT_KEYS, mapContract } from "./resources/contracts";
import { groupIndex, STUDENT_KEYS, toRow } from "./resources/students";
import { contractItem, studentItem } from "./schemas";
import { createHemisDataSource, type DataEndpoint, type HemisDataSource, type QueryParams } from "./source";
import { hemisTime } from "./util";

export const REFRESH_COOLDOWN_MS = 60_000;
export const REFRESH_ACTION = "hemis.refresh";
const TUTOR_MAX_PAGES = 15;
const CONTRACT_MAX_PAGES = 3;

export type RefreshEntity = "student" | "tutor";
export type RefreshResult = { ok: boolean; tone: "success" | "warning" | "danger"; message: string; at: string | null };

/** Testlar uchun: HEMIS manbasi va vaqt. Ishlab chiqarishda — `createHemisDataSource()` (DB/env konfiguratsiyasi). */
export type RefreshOptions = { source?: HemisDataSource; now?: () => Date };

const inflight = new Set<string>();

/** Oxirgi yangilash urinishining vaqti (audit_log) — 60 s cheklovi va UI'dagi "oxirgi yangilangan" uchun. */
export async function lastRefreshAt(entity: RefreshEntity, entityId: string, onlyOk = false): Promise<Date | null> {
  const [r] = await db
    .select({ at: auditLog.at })
    .from(auditLog)
    .where(and(eq(auditLog.action, REFRESH_ACTION), eq(auditLog.entity, entity), eq(auditLog.entityId, entityId), onlyOk ? sql`(${auditLog.after}->>'ok')::boolean` : undefined))
    .orderBy(desc(auditLog.at))
    .limit(1);
  return r?.at ?? null;
}

/** Cheklov tekshiruvi: 60 s ichida urinish bo'lgan bo'lsa — qolgan soniyalar, aks holda 0. */
export async function cooldownLeft(entity: RefreshEntity, entityId: string, now: Date = new Date()): Promise<number> {
  const [r] = await db
    .select({ at: auditLog.at })
    .from(auditLog)
    .where(and(eq(auditLog.action, REFRESH_ACTION), eq(auditLog.entity, entity), eq(auditLog.entityId, entityId), gt(auditLog.at, new Date(now.getTime() - REFRESH_COOLDOWN_MS))))
    .orderBy(desc(auditLog.at))
    .limit(1);
  if (!r) return 0;
  return Math.max(1, Math.ceil((r.at.getTime() + REFRESH_COOLDOWN_MS - now.getTime()) / 1000));
}

/** So'rovlar sonini hisoblaydigan o'ram (audit uchun). */
function counted(src: HemisDataSource): { src: HemisDataSource; calls: () => number } {
  let n = 0;
  return {
    src: {
      versionInfo: () => src.versionInfo(),
      listPage: (e, p, page) => {
        n++;
        return src.listPage(e, p, page);
      },
    },
    calls: () => n,
  };
}

/** Butun yangilashni to'xtatadigan HEMIS xatolari (limit, circuit, avtorizatsiya, sozlama). */
const fatal = (e: unknown) => isHemisError(e) && ["RATE_LIMITED", "CIRCUIT_OPEN", "UNAUTHORIZED", "CONFIG"].includes(e.code);
const codeOf = (e: unknown) => (isHemisError(e) ? e.code : e instanceof Error ? e.name : "error");

function fatalMessage(e: unknown): string {
  const c = codeOf(e);
  if (c === "CONFIG") return "Sozlanmagan: HEMIS API manzili yoki tokeni. Sozlamalar → Integratsiya.";
  if (c === "UNAUTHORIZED") return "HEMIS API tokeni rad etildi (401/403). Sozlamalarda tokenni yangilang.";
  if (c === "RATE_LIMITED" || c === "CIRCUIT_OPEN") return "HEMIS so'rovlar limiti band — birozdan so'ng qayta urinib ko'ring.";
  return `HEMIS bilan bog'lanib bo'lmadi (${c}).`;
}

type Guarded = { ok: true; release: () => void } | { ok: false; result: RefreshResult };

async function guard(entity: RefreshEntity, id: string, now: Date): Promise<Guarded> {
  const key = `${entity}:${id}`;
  if (inflight.has(key)) return { ok: false, result: { ok: false, tone: "warning", message: "Yangilash allaqachon bajarilmoqda.", at: null } };
  const left = await cooldownLeft(entity, id, now);
  if (left > 0) return { ok: false, result: { ok: false, tone: "warning", message: `Yaqinda yangilangan — ${left} soniyadan so'ng qayta urinib ko'ring.`, at: null } };
  inflight.add(key);
  return { ok: true, release: () => inflight.delete(key) };
}

async function writeAudit(actor: Actor, entity: RefreshEntity, entityId: string, facultyId: string | null, after: Record<string, unknown>): Promise<void> {
  await audit(actor, { action: REFRESH_ACTION, entity, entityId, facultyId, after });
}

// ---------------------------------------------------------------------------------------------
// Talaba

type StudentRefreshStats = { found: boolean; contracts: number; contractsUnmapped: number; lessons: number | null; lessonsError: string | null; requests: number; error: string | null };

/** HEMIS'dan bitta talabani yangilaydi (ruxsat/scope — chaqiruvchida). */
export async function refreshStudentFromHemis(actor: Actor, studentId: string, opts: RefreshOptions = {}): Promise<RefreshResult> {
  const now = opts.now?.() ?? new Date();
  const [st] = await db
    .select({ id: students.id, hemisId: students.hemisId, idNumber: students.studentIdNumber, facultyId: students.facultyId })
    .from(students)
    .where(eq(students.id, studentId))
    .limit(1);
  if (!st) return { ok: false, tone: "danger", message: "Talaba topilmadi.", at: null };
  if (!(st.hemisId > 0)) return { ok: false, tone: "warning", message: "Bu yozuv HEMIS'dan kelmagan — yangilab bo'lmaydi.", at: null };
  if (!st.idNumber) return { ok: false, tone: "warning", message: "Sinxronlanmagan: talaba ID raqami yo'q — HEMIS'dan qidirib bo'lmaydi.", at: null };

  const g = await guard("student", st.id, now);
  if (!g.ok) return g.result;
  const { src, calls } = counted(opts.source ?? createHemisDataSource());
  const stats: StudentRefreshStats = { found: false, contracts: 0, contractsUnmapped: 0, lessons: null, lessonsError: null, requests: 0, error: null };
  let result: RefreshResult;
  try {
    // 1) student-list?search=<student_id_number>
    const pg = await src.listPage("student-list", { search: st.idNumber }, 1);
    const raw = pg.items.find((it) => Number((it as { id?: unknown })?.id) === st.hemisId);
    if (raw) {
      const parsed = studentItem.safeParse(raw);
      if (!parsed.success) throw Object.assign(new Error("student_item_invalid"), { name: "VALIDATION" });
      const ix = { depts: await loadDeptIndex(db), grp: await groupIndex({ db }) };
      const row = toRow(raw, parsed.data, ix, new Date(), false);
      // PINFL kaliti yo'q (dev) bo'lsa — mavjud xesh null bilan ustidan yozilmaydi
      const keys = row.pinflHash ? STUDENT_KEYS : STUDENT_KEYS.filter((k) => k !== "pinflHash");
      await db
        .insert(students)
        .values(row)
        .onConflictDoUpdate({ target: students.hemisId, set: { ...excludedSet(students, keys), updatedAt: sql`now()` } });
      stats.found = true;
    }

    // 2) contract-list?_student=<hemis_id>
    let page = 1;
    let pages = 1;
    do {
      const cp = await src.listPage("contract-list", { _student: st.hemisId }, page);
      pages = cp.pageCount;
      const rows = [];
      for (const it of cp.items) {
        const p = contractItem.safeParse(it);
        if (!p.success || p.data._student !== st.hemisId) continue;
        const m = mapContract(p.data._data);
        if (m.amount === null) {
          stats.contractsUnmapped++;
          continue;
        }
        rows.push({
          hemisId: p.data.id,
          studentHemisId: st.hemisId,
          studentId: st.id,
          educationYear: p.data._education_year === null || p.data._education_year === undefined ? educationYearCode(now) : String(p.data._education_year),
          contractTypeCode: m.type,
          amount: m.amount,
          paid: m.paid,
          debt: m.debt,
          hemisUpdatedAt: hemisTime(p.data.updated_at),
          syncedAt: new Date(),
        });
      }
      const valid = rows;
      if (valid.length) {
        await db
          .insert(studentContracts)
          .values(valid)
          .onConflictDoUpdate({ target: studentContracts.hemisId, set: { ...excludedSet(studentContracts, CONTRACT_KEYS), updatedAt: sql`now()` } });
      }
      stats.contracts += valid.length;
      page++;
    } while (page <= pages && page <= CONTRACT_MAX_PAGES);

    // 3) attendance-list?_student=<hemis_id> — kesh tozalanadi va qayta to'ldiriladi
    clearLessonAbsences(st.hemisId);
    const la = await getLessonAbsences(st.hemisId, src);
    stats.lessons = la.error ? null : la.rows.length;
    stats.lessonsError = la.error;

    stats.requests = calls();
    const at = new Date().toISOString();
    if (!stats.found) {
      result = { ok: false, tone: "warning", message: "HEMIS'da talaba (o'qiyotganlar ro'yxatida) topilmadi — asosiy ma'lumot o'zgartirilmadi; kontrakt va davomat tekshirildi.", at };
    } else {
      const parts = ["Talaba ma'lumoti HEMIS'dan yangilandi", `kontrakt: ${stats.contracts} ta`, stats.lessons === null ? `darslar: olinmadi (${stats.lessonsError})` : `qoldirilgan darslar: ${stats.lessons} ta`];
      result = { ok: true, tone: stats.lessons === null ? "warning" : "success", message: `${parts.join(" · ")}.`, at };
    }
  } catch (e) {
    stats.requests = calls();
    stats.error = codeOf(e);
    result = { ok: false, tone: "danger", message: fatal(e) ? fatalMessage(e) : `Yangilashda xatolik (${stats.error}).`, at: null };
  } finally {
    g.release();
  }
  await writeAudit(actor, "student", st.id, st.facultyId, { ok: result.ok, ...stats });
  return result;
}

// ---------------------------------------------------------------------------------------------
// Tyutor

type EmpRaw = { id?: unknown; full_name?: unknown; tutorGroups?: unknown };
const norm = (s: unknown) => (typeof s === "string" ? s.trim().replace(/\s+/g, " ").toLocaleLowerCase("uz") : "");

/** `employee-list` sahifasidan shu tyutorni topish: avval HEMIS id, bo'lmasa F.I.O. */
function pickTutor(items: unknown[], hemisId: number, name: string): EmpRaw | undefined {
  const list = items as EmpRaw[];
  return list.find((r) => Number(r?.id) === hemisId) ?? list.find((r) => norm(r?.full_name) === norm(name) && Array.isArray(r?.tutorGroups));
}

/** HEMIS'dan bitta tyutorning guruhlari va talabalarini yangilaydi (ruxsat/scope — chaqiruvchida). */
export async function refreshTutorFromHemis(actor: Actor, tutorId: string, opts: RefreshOptions = {}): Promise<RefreshResult> {
  const now = opts.now?.() ?? new Date();
  const [t] = await db
    .select({ id: tutors.id, facultyId: tutors.facultyId, hemisId: employees.hemisId, name: employees.fullName })
    .from(tutors)
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .where(eq(tutors.id, tutorId))
    .limit(1);
  if (!t) return { ok: false, tone: "danger", message: "Tyutor topilmadi.", at: null };
  if (!(t.hemisId > 0)) return { ok: false, tone: "warning", message: "Bu xodim HEMIS'dan kelmagan — yangilab bo'lmaydi.", at: null };

  const g = await guard("tutor", t.id, now);
  if (!g.ok) return g.result;
  const { src, calls } = counted(opts.source ?? createHemisDataSource());
  const stats: Record<string, unknown> = { found: false, via: null, hemisGroups: 0, knownGroups: 0, groups: null, students: null, requests: 0, error: null };
  let result: RefreshResult;
  try {
    const q = (params: QueryParams, page: number) => src.listPage("employee-list" satisfies DataEndpoint, { type: "tutor", ...params }, page);
    // 1) search=<F.I.O.> — odatda 1 so'rov
    let hit = pickTutor((await q({ search: t.name }, 1)).items, t.hemisId, t.name);
    if (hit) stats.via = "search";
    // 2) zaxira: type=tutor sahifalab (≤ 15 sahifa), topilgach to'xtaydi
    if (!hit) {
      let page = 1;
      let pages = 1;
      do {
        const pg = await q({}, page);
        pages = pg.pageCount;
        hit = pickTutor(pg.items, t.hemisId, t.name);
        page++;
      } while (!hit && page <= pages && page <= TUTOR_MAX_PAGES);
      if (hit) stats.via = "pages";
    }
    stats.requests = calls();
    const at = new Date().toISOString();
    if (!hit) {
      result = { ok: false, tone: "warning", message: "HEMIS tyutorlar ro'yxatida bu xodim topilmadi — biriktirishlar o'zgartirilmadi.", at };
    } else {
      stats.found = true;
      const ids = [...new Set((Array.isArray(hit.tutorGroups) ? (hit.tutorGroups as { id?: unknown }[]) : []).map((x) => Number(x?.id)).filter((n) => Number.isInteger(n) && n > 0))];
      stats.hemisGroups = ids.length;
      const known = ids.length ? await db.select({ id: groups.id }).from(groups).where(inArray(groups.hemisId, ids)) : [];
      stats.knownGroups = known.length;
      if (ids.length && !known.length) {
        // guruhlar hali sinxronlanmagan — mavjud biriktirishlar yopib yuborilmasin
        result = { ok: false, tone: "warning", message: `Sinxronlanmagan: HEMIS'dagi ${ids.length} ta guruh ERP bazasida yo'q — avval guruhlarni sinxronlang (Sinxronlash sahifasi).`, at };
      } else {
        const r = await applyTutorApiGroups(t.id, ids, now);
        stats.groups = r.groups;
        stats.students = r.students;
        const missing = ids.length - known.length;
        result = {
          ok: true,
          tone: missing ? "warning" : "success",
          message: `Tyutor HEMIS'dan yangilandi · guruhlar: ${r.groups} ta · talabalar: ${r.students} ta${missing ? ` · ${missing} ta guruh bazada yo'q (sinxronlanmagan)` : ""}.`,
          at,
        };
      }
    }
  } catch (e) {
    stats.requests = calls();
    stats.error = codeOf(e);
    result = { ok: false, tone: "danger", message: fatal(e) ? fatalMessage(e) : `Yangilashda xatolik (${String(stats.error)}).`, at: null };
  } finally {
    g.release();
  }
  await writeAudit(actor, "tutor", t.id, t.facultyId, { ok: result.ok, ...stats });
  return result;
}
