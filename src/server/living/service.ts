/**
 * D-125 · Talabaning yashash joyi (ERP). Tyutor (o'z talabasi) yoki admin `students.profile_ext.edit` bilan to'ldiradi:
 * yashash turi (`h_accommodation` — tashrif normasi kategoriyalari bilan mos), viloyat/tuman (`h_soato`), manzil matni,
 * uy egasi telefoni (ixtiyoriy) va xarita nuqtasi — FAQAT joyida GPS (aniqlik ≤ 100 m, fix ≤ 3 daq; `checkVisitGeo` qoidalari)
 * yoki tashrif GPS'idan nusxa. Qo'lda nuqta qo'yilmaydi.
 *
 *  - ERP qiymati HEMIS'dan ustun: norma kategoriyasi (`visits/norms.ts`), avto-qabul masofasi (`visits/review.ts`),
 *    tashrif masofasi (`visits/service.ts`) — `coalesce(student_living.*, students.*)`.
 *  - PII (manzil, telefon) — secret-box; ko'rish `students.read_sensitive` + audit `student.living.view`.
 *  - Har saqlash: `student_living_history` (PII qiymatsiz) + audit `student.living.update`.
 *  - Admin (`settings.manage`): qabul qilingan tashrif nuqtasini manzil sifatida qabul qilish (`adoptVisitGeo`).
 */
import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { classifiers } from "../../db/schema/org";
import { students } from "../../db/schema/students";
import { studentLiving, studentLivingHistory, type LivingSource } from "../../db/schema/living";
import { users } from "../../db/schema/auth";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../http/errors";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { hasPermission, requirePermission } from "../rbac";
import { open, seal } from "../security/secret-box";
import { studentScopeWhere } from "../students/scope";
import { checkVisitGeo } from "../visits/geo";
import { ADDRESS_MAX, cleanAddress, districtMatchesProvince, livingComplete, livingDiff, maskPhone, normalizeUzPhone, type LivingSnapshot } from "./rules";

const AAD_ADDRESS = "student_living.address_enc";
const AAD_PHONE = "student_living.landlord_phone_enc";

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []) as Row[];
const dec = (v: string | null, aad: string): string | null => {
  if (!v) return null;
  try {
    return open(v, aad);
  } catch {
    return null;
  }
};

export type CodeName = { code: string; name: string };
export type LivingOptions = { accommodation: CodeName[]; provinces: CodeName[]; districts: CodeName[] };

let optCache: { v: LivingOptions; at: number } | null = null;
export async function livingFormOptions(): Promise<LivingOptions> {
  if (optCache && Date.now() - optCache.at < 10 * 60_000) return optCache.v;
  const rows = await db
    .select({ c: classifiers.classifier, code: classifiers.code, name: sql<string>`${classifiers.name}->>'uz'` })
    .from(classifiers)
    .where(sql`${classifiers.classifier} in ('h_accommodation', 'h_soato')`)
    .orderBy(classifiers.code);
  const v: LivingOptions = {
    accommodation: rows.filter((r) => r.c === "h_accommodation").map((r) => ({ code: r.code, name: r.name })),
    provinces: rows.filter((r) => r.c === "h_soato" && r.code.length === 4).map((r) => ({ code: r.code, name: r.name })),
    districts: rows.filter((r) => r.c === "h_soato" && r.code.length > 4).map((r) => ({ code: r.code, name: r.name })),
  };
  optCache = { v, at: Date.now() };
  return v;
}

async function studentInScope(actor: Actor, id: string, perm: "students.read" | "students.read_sensitive" | "students.profile_ext.edit") {
  const sid = assertUuid(id);
  const [s] = await db
    .select({ id: students.id, facultyId: students.facultyId, fullName: students.fullName, acc: students.accommodationCode, prov: students.provinceCode, dist: students.districtCode, lat: students.geoLat, lng: students.geoLng })
    .from(students)
    .where(and(eq(students.id, sid), studentScopeWhere(actor, perm)))
    .limit(1);
  if (!s) throw new NotFoundError();
  return s;
}

export function canEditLiving(actor: Actor): boolean {
  return hasPermission(actor, "students.profile_ext.edit");
}
export function canAdoptVisitGeo(actor: Actor): boolean {
  return hasPermission(actor, "settings.manage");
}

export type LivingHistoryItem = { at: string; by: string | null; source: string; changes: Record<string, unknown> };
export type LivingView = {
  studentId: string;
  erp: {
    accommodationCode: string | null;
    provinceCode: string | null;
    districtCode: string | null;
    hasAddress: boolean;
    hasLandlordPhone: boolean;
    geo: { accuracyM: number | null; takenAt: string | null; source: string | null; visitId: string | null } | null;
    source: string;
    updatedAt: string;
    updatedBy: string | null;
  } | null;
  hemis: { accommodationCode: string | null; provinceCode: string | null; districtCode: string | null; hasGeo: boolean };
  effective: { accommodationCode: string | null; accommodationFrom: "erp" | "hemis" | null; hasGeo: boolean; geoFrom: "erp" | "hemis" | null };
  complete: boolean;
  history: LivingHistoryItem[];
  /** Admin: talabada nuqta yo'q, lekin qabul qilingan GPS'li tashrif bor. */
  adoptCandidate: { visitId: string; visitedAt: string; accuracyM: number | null; tutorName: string | null } | null;
  canEdit: boolean;
  canSeeSensitive: boolean;
  canAdopt: boolean;
};

export async function getLivingView(actor: Actor, studentId: string): Promise<LivingView> {
  requirePermission(actor, "students.read");
  const s = await studentInScope(actor, studentId, "students.read");
  const [erp] = await db
    .select({ l: studentLiving, by: users.name })
    .from(studentLiving)
    .leftJoin(users, eq(users.id, studentLiving.updatedBy))
    .where(eq(studentLiving.studentId, s.id))
    .limit(1);
  const hist = await db
    .select({ at: studentLivingHistory.createdAt, by: users.name, source: studentLivingHistory.source, changes: studentLivingHistory.changes })
    .from(studentLivingHistory)
    .leftJoin(users, eq(users.id, studentLivingHistory.changedBy))
    .where(eq(studentLivingHistory.studentId, s.id))
    .orderBy(desc(studentLivingHistory.createdAt))
    .limit(20);
  const l = erp?.l ?? null;
  const erpGeo = l && l.geoLat !== null && l.geoLng !== null;
  const hemisGeo = s.lat !== null && s.lng !== null;
  const canAdopt = canAdoptVisitGeo(actor);
  let adoptCandidate: LivingView["adoptCandidate"] = null;
  if (canAdopt && !erpGeo && !hemisGeo) {
    const r = rowsOf(
      await db.execute(sql`select v.id, v.visited_at, v.geo_accuracy_m, e.full_name tutor_name from visits v
        left join tutors t on t.id = v.tutor_id left join employees e on e.id = t.employee_id
        where v.student_id = ${s.id} and v.deleted_at is null and v.review_status = 'approved' and v.kind <> 'online'
          and v.geo_lat is not null and v.geo_lng is not null and v.geo_accuracy_m <= 100
        order by v.visited_at desc limit 1`),
    )[0];
    if (r) adoptCandidate = { visitId: String(r.id), visitedAt: new Date(String(r.visited_at)).toISOString(), accuracyM: r.geo_accuracy_m == null ? null : Number(r.geo_accuracy_m), tutorName: (r.tutor_name as string | null) ?? null };
  }
  const accFrom = l?.accommodationCode ? "erp" : s.acc ? "hemis" : null;
  return {
    studentId: s.id,
    erp: l
      ? {
          accommodationCode: l.accommodationCode,
          provinceCode: l.provinceCode,
          districtCode: l.districtCode,
          hasAddress: !!l.addressEnc,
          hasLandlordPhone: !!l.landlordPhoneEnc,
          geo: erpGeo ? { accuracyM: l.geoAccuracyM, takenAt: l.geoTakenAt?.toISOString() ?? null, source: l.geoSource, visitId: l.geoVisitId } : null,
          source: l.source,
          updatedAt: l.updatedAt.toISOString(),
          updatedBy: erp?.by ?? null,
        }
      : null,
    hemis: { accommodationCode: s.acc, provinceCode: s.prov, districtCode: s.dist, hasGeo: hemisGeo },
    effective: { accommodationCode: l?.accommodationCode ?? s.acc, accommodationFrom: accFrom, hasGeo: !!erpGeo || hemisGeo, geoFrom: erpGeo ? "erp" : hemisGeo ? "hemis" : null },
    complete: livingComplete(l ? { accommodationCode: l.accommodationCode, hasGeo: !!erpGeo } : null),
    history: hist.map((h) => ({ at: h.at.toISOString(), by: h.by ?? null, source: h.source, changes: h.changes })),
    adoptCandidate,
    canEdit: canEditLiving(actor),
    canSeeSensitive: hasPermission(actor, "students.read_sensitive"),
    canAdopt,
  };
}

/** PII ko'rish: manzil, uy egasi telefoni, nuqta koordinatasi. `students.read_sensitive` + audit. */
export async function revealLivingSensitive(actor: Actor, studentId: string, meta: RequestMeta = {}) {
  requirePermission(actor, "students.read_sensitive");
  const s = await studentInScope(actor, studentId, "students.read_sensitive");
  const [l] = await db.select().from(studentLiving).where(eq(studentLiving.studentId, s.id)).limit(1);
  await audit(actor, { action: "student.living.view", entity: "student", entityId: s.id, facultyId: s.facultyId }, meta);
  return {
    address: l ? dec(l.addressEnc, AAD_ADDRESS) : null,
    landlordPhone: l ? dec(l.landlordPhoneEnc, AAD_PHONE) : null,
    landlordPhoneMasked: l ? maskPhone(dec(l.landlordPhoneEnc, AAD_PHONE)) : null,
    geo: l && l.geoLat !== null && l.geoLng !== null ? { lat: Number(l.geoLat), lng: Number(l.geoLng), accuracyM: l.geoAccuracyM } : null,
  };
}

export type LivingInput = {
  /** Optimistik qulf: mavjud yozuvni tahrirlashda `updatedAt` (ISO), yangi yozuvda null. */
  updatedAt: string | null;
  accommodationCode?: string | null;
  provinceCode?: string | null;
  districtCode?: string | null;
  /** `undefined` — o'zgarmaydi; "" — o'chiriladi. */
  address?: string;
  landlordPhone?: string;
  /** Joriy qurilma GPS fix'i ("Hozirgi joyni manzil sifatida belgilash"). */
  geo?: { lat: number; lng: number; accuracyM: number; takenAt: string } | null;
};

function snapshotOf(l: typeof studentLiving.$inferSelect | null): LivingSnapshot | null {
  if (!l) return null;
  return {
    accommodationCode: l.accommodationCode,
    provinceCode: l.provinceCode,
    districtCode: l.districtCode,
    address: dec(l.addressEnc, AAD_ADDRESS),
    landlordPhone: dec(l.landlordPhoneEnc, AAD_PHONE),
    geo: l.geoLat !== null && l.geoLng !== null ? { lat: Number(l.geoLat), lng: Number(l.geoLng), accuracyM: l.geoAccuracyM, source: l.geoSource } : null,
  };
}

/** Saqlash (karta yoki tashrif formasi). Faqat berilgan maydonlar o'zgaradi. */
export async function saveLiving(actor: Actor, studentId: string, input: LivingInput, source: LivingSource = "card", meta: RequestMeta = {}, now = new Date()) {
  requirePermission(actor, "students.profile_ext.edit");
  const s = await studentInScope(actor, studentId, "students.profile_ext.edit");
  const opts = await livingFormOptions();
  const fields: Record<string, string> = {};
  const has = (k: keyof LivingInput) => Object.prototype.hasOwnProperty.call(input, k) && input[k] !== undefined;
  if (has("accommodationCode") && input.accommodationCode && !opts.accommodation.some((o) => o.code === input.accommodationCode)) fields.accommodationCode = "Yashash turi noto'g'ri";
  if (has("provinceCode") && input.provinceCode && !opts.provinces.some((o) => o.code === input.provinceCode)) fields.provinceCode = "Viloyat noto'g'ri";
  if (has("districtCode") && input.districtCode && !opts.districts.some((o) => o.code === input.districtCode)) fields.districtCode = "Tuman noto'g'ri";
  let address: string | null | undefined;
  if (has("address")) {
    address = cleanAddress(input.address ?? "");
    if (address && address.length > ADDRESS_MAX) fields.address = `Ko'pi bilan ${ADDRESS_MAX} belgi`;
  }
  let phone: string | null | undefined;
  if (has("landlordPhone")) {
    const raw = (input.landlordPhone ?? "").trim();
    phone = raw ? normalizeUzPhone(raw) : null;
    if (raw && !phone) fields.landlordPhone = "Telefon raqami noto'g'ri (masalan: +998 90 123 45 67)";
  }
  let geo: { lat: number; lng: number; accuracyM: number; takenAt: Date } | null | undefined;
  if (input.geo) {
    try {
      const g = checkVisitGeo("home", input.geo, now, now);
      if (g) geo = { lat: g.lat, lng: g.lng, accuracyM: Math.round(g.accuracyM), takenAt: g.takenAt };
    } catch (e) {
      const f = (e as ValidationError).fields;
      fields.geo = f?.geo ?? "Joylashuv noto'g'ri";
    }
  }
  if (Object.keys(fields).length) throw new ValidationError("Ma'lumot noto'g'ri", fields);

  const [cur] = await db.select().from(studentLiving).where(eq(studentLiving.studentId, s.id)).limit(1);
  if (cur && input.updatedAt !== null && new Date(input.updatedAt).getTime() !== cur.updatedAt.getTime()) throw new ConflictError("Ma'lumotni boshqa foydalanuvchi o'zgartirgan — sahifani yangilang", { currentUpdatedAt: cur.updatedAt.toISOString() });
  const before = snapshotOf(cur ?? null);
  const prov = has("provinceCode") ? (input.provinceCode ?? null) : (cur?.provinceCode ?? null);
  const dist = has("districtCode") ? (input.districtCode ?? null) : (cur?.districtCode ?? null);
  if (!districtMatchesProvince(prov, dist)) throw new ValidationError("Tuman viloyatga mos emas", { districtCode: "Tuman tanlangan viloyatga tegishli emas" });

  const values = {
    accommodationCode: has("accommodationCode") ? (input.accommodationCode ?? null) : (cur?.accommodationCode ?? null),
    provinceCode: prov,
    districtCode: dist,
    addressEnc: address === undefined ? (cur?.addressEnc ?? null) : address ? seal(address, AAD_ADDRESS) : null,
    landlordPhoneEnc: phone === undefined ? (cur?.landlordPhoneEnc ?? null) : phone ? seal(phone, AAD_PHONE) : null,
    ...(geo
      ? { geoLat: geo.lat, geoLng: geo.lng, geoAccuracyM: geo.accuracyM, geoTakenAt: geo.takenAt, geoSource: "device_gps", geoVisitId: null }
      : {}),
    source,
    updatedBy: actor.userId,
    updatedAt: now,
  };
  const after: LivingSnapshot = {
    accommodationCode: values.accommodationCode,
    provinceCode: values.provinceCode,
    districtCode: values.districtCode,
    address: address === undefined ? (before?.address ?? null) : address,
    landlordPhone: phone === undefined ? (before?.landlordPhone ?? null) : phone,
    geo: geo ? { lat: geo.lat, lng: geo.lng, accuracyM: geo.accuracyM, source: "device_gps" } : (before?.geo ?? null),
  };
  const changes = livingDiff(before, after);
  if (!Object.keys(changes).length && cur) return { changed: false, updatedAt: cur.updatedAt.toISOString() };
  const [row] = cur
    ? await db.update(studentLiving).set(values).where(eq(studentLiving.studentId, s.id)).returning({ updatedAt: studentLiving.updatedAt })
    : await db.insert(studentLiving).values({ studentId: s.id, ...values }).returning({ updatedAt: studentLiving.updatedAt });
  await db.insert(studentLivingHistory).values({ studentId: s.id, changedBy: actor.userId, source, changes });
  await audit(actor, { action: "student.living.update", entity: "student", entityId: s.id, facultyId: s.facultyId, after: { source, fields: Object.keys(changes) } }, meta);
  return { changed: true, updatedAt: row.updatedAt.toISOString() };
}

/**
 * Tashrif GPS nuqtasini talabaning yashash nuqtasi sifatida saqlash.
 *  - `admin`: `settings.manage`, tashrif QABUL QILINGAN, talabada ERP/HEMIS nuqtasi yo'q.
 *  - `tutor` (tashrif formasi, birinchi tashrif): o'z tashrifi, yaratilganiga ≤ 15 daq, talabada ERP nuqtasi yo'q.
 * Ikkalasida: onlayn emas, GPS aniqligi ≤ 100 m.
 */
export async function adoptVisitGeo(actor: Actor, visitId: string, mode: "admin" | "tutor", meta: RequestMeta = {}, extra: { accommodationCode?: string | null } = {}, now = new Date()) {
  const vid = assertUuid(visitId);
  if (mode === "admin" && !canAdoptVisitGeo(actor)) throw new ForbiddenError();
  if (mode === "tutor") requirePermission(actor, "students.profile_ext.edit");
  const v = rowsOf(
    await db.execute(sql`select v.id, v.student_id, v.tutor_id, v.kind, v.review_status, v.geo_lat, v.geo_lng, v.geo_accuracy_m, v.geo_taken_at, v.created_at
      from visits v where v.id = ${vid} and v.deleted_at is null limit 1`),
  )[0];
  if (!v) throw new NotFoundError("Tashrif topilmadi");
  const s = await studentInScope(actor, String(v.student_id), mode === "admin" ? "students.read" : "students.profile_ext.edit");
  if (v.kind === "online" || v.geo_lat == null || v.geo_lng == null) throw new ValidationError("Tashrifda GPS nuqtasi yo'q", { visit: "Onlayn yoki joylashuvsiz tashrif" });
  const acc = v.geo_accuracy_m == null ? null : Number(v.geo_accuracy_m);
  if (acc === null || acc > 100) throw new ValidationError("GPS aniqligi past", { visit: "Tashrif GPS aniqligi 100 m dan katta" });
  if (mode === "admin") {
    if (v.review_status !== "approved") throw new ValidationError("Tashrif hali qabul qilinmagan", { visit: "Faqat qabul qilingan tashrif nuqtasi" });
    if (s.lat !== null && s.lng !== null) throw new ConflictError("Talabada HEMIS koordinatasi bor");
  } else {
    if (!actor.tutorId || v.tutor_id !== actor.tutorId) throw new ForbiddenError();
    if (now.getTime() - new Date(String(v.created_at)).getTime() > 15 * 60_000) throw new ValidationError("Muddat o'tgan", { visit: "Tashrif yaratilganidan 15 daqiqa o'tgan" });
  }
  const [cur] = await db.select().from(studentLiving).where(eq(studentLiving.studentId, s.id)).limit(1);
  if (cur?.geoLat != null) throw new ConflictError("Talabaning yashash nuqtasi allaqachon belgilangan");
  let accCode = cur?.accommodationCode ?? null;
  if (extra.accommodationCode) {
    const opts = await livingFormOptions();
    if (!opts.accommodation.some((o) => o.code === extra.accommodationCode)) throw new ValidationError("Yashash turi noto'g'ri", { accommodationCode: "Yashash turi noto'g'ri" });
    accCode = extra.accommodationCode;
  }
  const source: LivingSource = mode === "admin" ? "visit_adopt" : "visit_form";
  const values = {
    accommodationCode: accCode,
    geoLat: Number(v.geo_lat),
    geoLng: Number(v.geo_lng),
    geoAccuracyM: Math.round(acc),
    geoTakenAt: v.geo_taken_at ? new Date(String(v.geo_taken_at)) : null,
    geoSource: "visit_gps",
    geoVisitId: vid,
    source,
    updatedBy: actor.userId,
    updatedAt: now,
  };
  if (cur) await db.update(studentLiving).set(values).where(eq(studentLiving.studentId, s.id));
  else await db.insert(studentLiving).values({ studentId: s.id, ...values });
  const before = snapshotOf(cur ?? null);
  const changes = livingDiff(before, { ...(before ?? { provinceCode: null, districtCode: null, address: null, landlordPhone: null }), accommodationCode: accCode, geo: { lat: values.geoLat, lng: values.geoLng, accuracyM: values.geoAccuracyM, source: "visit_gps" } } as LivingSnapshot);
  await db.insert(studentLivingHistory).values({ studentId: s.id, changedBy: actor.userId, source, changes: { ...changes, visitId: vid } });
  await audit(actor, { action: "student.living.adopt_visit_geo", entity: "student", entityId: s.id, facultyId: s.facultyId, after: { visitId: vid, mode } }, meta);
  // Admin tasdiqlagan nuqta — kutilayotgan tashriflar masofa bo'yicha qayta baholanadi (inson qarori bo'lganlarga tegmaydi).
  // Tyutor rejimida QAYTA BAHOLANMAYDI: tashrif o'z nuqtasini "manzil" qilib o'zini avto-qabul qilmasin.
  if (mode === "admin") try {
    const { autoReviewVisits } = await import("../visits/review");
    const pend = rowsOf(await db.execute(sql`select id from visits where student_id = ${s.id} and deleted_at is null and reviewed_by is null and review_status = 'pending'`));
    if (pend.length) await autoReviewVisits(pend.map((p) => String(p.id)), now);
  } catch {
    /* qayta baholash ixtiyoriy */
  }
  return { studentId: s.id };
}

/** Tyutor formasi uchun: qaysi talabalarda ERP yashash nuqtasi yo'q. */
export async function studentsWithoutLivingGeo(studentIds: string[]): Promise<Set<string>> {
  if (!studentIds.length) return new Set();
  const have = rowsOf(
    await db.execute(sql`select student_id from student_living where geo_lat is not null and student_id in (${sql.join(
      studentIds.map((x) => sql`${x}::uuid`),
      sql`, `,
    )})`),
  );
  const s = new Set(have.map((r) => String(r.student_id)));
  return new Set(studentIds.filter((x) => !s.has(x)));
}

/* ───────────────────────── Ommaviy holat ───────────────────────── */

const COMPLETE = sql`sl.accommodation_code is not null and sl.geo_lat is not null`;

/** Tyutorning faol talabalari: jami va to'ldirilmaganlar. */
export async function tutorLivingCounts(tutorId: string): Promise<{ total: number; missing: number }> {
  const r = rowsOf(
    await db.execute(sql`select count(*)::int total, count(*) filter (where not coalesce(${COMPLETE}, false))::int missing
      from tutor_students ts join students s on s.id = ts.student_id and s.hemis_active
      left join student_living sl on sl.student_id = s.id
      where ts.tutor_id = ${tutorId} and ts.valid_to is null`),
  )[0];
  return { total: Number(r?.total ?? 0), missing: Number(r?.missing ?? 0) };
}

export type LivingCompletionRow = { facultyId: string | null; facultyName: string; total: number; complete: number; withGeo: number; pct: number };

/** Fakultet bo'yicha to'ldirilganlik (faol talabalar). Scope — `students.read`. */
export async function livingCompletionByFaculty(actor: Actor, facultyId?: string | null): Promise<{ rows: LivingCompletionRow[]; total: number; complete: number; pct: number }> {
  requirePermission(actor, "students.read");
  const scope = studentScopeWhere(actor, "students.read");
  const res = rowsOf(
    await db.execute(sql`select s.faculty_id, coalesce(d.name->>'uz', 'Fakultet ko''rsatilmagan') faculty_name, count(*)::int total,
        count(*) filter (where ${COMPLETE})::int complete, count(*) filter (where sl.geo_lat is not null or s.geo_lat is not null)::int with_geo
      from students s left join departments d on d.id = s.faculty_id left join student_living sl on sl.student_id = s.id
      where s.hemis_active ${scope ? sql`and ${scope}` : sql``} ${facultyId ? sql`and s.faculty_id = ${facultyId}` : sql``}
      group by 1, 2 order by 2`),
  );
  const rows = res.map<LivingCompletionRow>((x) => {
    const total = Number(x.total ?? 0);
    const complete = Number(x.complete ?? 0);
    return { facultyId: (x.faculty_id as string | null) ?? null, facultyName: String(x.faculty_name), total, complete, withGeo: Number(x.with_geo ?? 0), pct: total ? Math.round((complete / total) * 1000) / 10 : 0 };
  });
  const total = rows.reduce((a, x) => a + x.total, 0);
  const complete = rows.reduce((a, x) => a + x.complete, 0);
  return { rows, total, complete, pct: total ? Math.round((complete / total) * 1000) / 10 : 0 };
}
