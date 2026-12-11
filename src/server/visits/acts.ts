/**
 * D-126 · Tasdiqlangan tashrif akti (chop etiladigan HTML `/visits/[id]/act` + QR → ochiq `/verify/act/<code>`).
 *
 *  - `ensureVisitActs`: qabul qilingan (`approved`) tashrif(lar)ga akt beradi — bitta subyekt (xonadon yoki yakka tashrif) =
 *    bitta akt; raqam `YYYY/<fakultet>/<NNNN>` (yil × fakultet bo'yicha ketma-ket, UNIQUE — poyga bo'lsa qayta urinish).
 *    Avto-qabul va qo'lda qabulda chaqiriladi; eski qabul qilinganlar — akt sahifasi birinchi ochilganda.
 *  - Holat saqlanmaydi: subyektda kamida bitta qabul qilingan (o'chirilmagan) tashrif → "haqiqiy", aks holda "bekor"
 *    (rad etilgan / o'chirilgan / qayta ko'rib chiqishga qaytgan).
 *  - `getActView`: tashrif scope'i (`visits.read`, 404). Manzil to'liq faqat `students.read_sensitive` scope'ida, aks holda
 *    qisqartirilgan; surat eskizlari ham faqat shu ruxsat bilan (har yuklash — API audit `visit.photo.view`). Akt ochilishi audit.
 *  - D-127: "Tashrif joyi" (o'nlik + DMS koordinata, ±m, fix vaqti, masofa, nuqta manzili — Yandex Geocoder faqat integratsiya
 *    kaliti bo'lsa, bir marta keshlanadi), talaba manzili zanjiri manba belgisi bilan (`acts-place.ts`), fakultet qisqa kodi (`acts-codes.ts`).
 *  - `verifyAct`: ochiq — imzo (HMAC) noto'g'ri → null (DB'ga murojaatsiz); natijada PII YO'Q: raqam, sana, holat, fakultet.
 */
import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { visitActs } from "../../db/schema/visits";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { requirePermission } from "../rbac";
import { open as openSealed, seal } from "../security/secret-box";
import { openInYandexHref, widgetSrc } from "../../components/visits/mapWidget";
import { actCode, actYear, facultyCodePart, formatActNumber, newActNonce, shortAddress, verifyActCode } from "./act-code";
import { actPartForFaculty } from "./acts-codes";
import { POINT_ADDRESS_NOTE, resolvePlaceAddress, type FetchLike, type PointAddress } from "./acts-geocoder";
import { ADDRESS_SOURCE_LABEL, distanceKm1, formatDecimal, formatDms, resolveAddress, type AddressSource } from "./acts-place";

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []) as Row[];

/** Qabul qilingan tashriflarga akt (mavjud bo'lsa — o'zgarishsiz). Xato tashrif qaroriga ta'sir qilmaydi (chaqiruvchi ushlaydi). */
export async function ensureVisitActs(visitIds: string[]): Promise<number> {
  const ids = [...new Set(visitIds)].filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  if (!ids.length) return 0;
  const res = await db.execute(sql`
    select v.id, coalesce(v.household_id, v.id) subject, v.visited_at, s.faculty_id, d.code fcode, d.hemis_id fhemis
      from visits v join students s on s.id = v.student_id left join departments d on d.id = s.faculty_id
     where v.id in (${sql.join(
       ids.map((x) => sql`${x}::uuid`),
       sql`, `,
     )}) and v.deleted_at is null and v.review_status = 'approved'
       and not exists (select 1 from visit_acts a where a.subject_key = coalesce(v.household_id, v.id))`);
  const seen = new Set<string>();
  let made = 0;
  for (const r of rowsOf(res)) {
    const subject = String(r.subject);
    if (seen.has(subject)) continue;
    seen.add(subject);
    const year = actYear(new Date(r.visited_at as string | Date));
    // D-127: fakultet qisqa kodi (admin xaritasi > avtomatik); fakultetsiz — eski zaxira. Mavjud aktlar raqami o'zgarmaydi.
    const part = (await actPartForFaculty((r.faculty_id as string | null) ?? null).catch(() => null)) ?? facultyCodePart(r.fcode as string | null, r.fhemis as number | null);
    for (let attempt = 0; attempt < 6; attempt++) {
      const [{ next }] = rowsOf(await db.execute(sql`select coalesce(max(seq), 0)::int + 1 next from visit_acts where year = ${year} and faculty_part = ${part}`)) as { next: number }[];
      const ins = await db
        .insert(visitActs)
        .values({
          subjectKey: subject,
          visitId: String(r.id),
          facultyId: (r.faculty_id as string | null) ?? null,
          year,
          facultyPart: part,
          seq: Number(next),
          number: formatActNumber(year, part, Number(next)),
          verifyNonce: newActNonce(),
        })
        .onConflictDoNothing()
        .returning({ id: visitActs.id });
      if (ins.length) {
        made++;
        break;
      }
      const [ex] = await db.select({ id: visitActs.id }).from(visitActs).where(eq(visitActs.subjectKey, subject)).limit(1);
      if (ex) break; // parallel so'rov allaqachon berdi
    }
  }
  return made;
}

export type ActStatus = "valid" | "void";

export type ActStudent = {
  visitId: string;
  fullName: string;
  groupName: string | null;
  status: string;
  address: string | null;
  /** D-127: manzil manbasi (zanjir: ERP yashash → HEMIS → viloyat/tuman). */
  addressSource: AddressSource | null;
  addressSourceLabel: string | null;
};

/** D-127: "Tashrif joyi" — aniq koordinata, aniqlik, fix vaqti, masofa, nuqta manzili (geokoder), xarita havolalari. */
export type ActPlace = {
  lat: number;
  lng: number;
  decimal: string;
  dms: string;
  accuracyM: number | null;
  takenAt: string | null;
  distanceKm: number | null;
  yandexUrl: string;
  widgetUrl: string;
  pointAddress: PointAddress & { note: string | null; shortened: boolean };
};

export type ActView = {
  act: { number: string; code: string; createdAt: string } | null;
  status: ActStatus;
  /** Nega akt yo'q (hali qabul qilinmagan). */
  missingReason: string | null;
  visit: {
    id: string;
    visitedAt: string;
    kind: string;
    tutorName: string;
    facultyName: string | null;
    geo: { lat: number; lng: number; accuracyM: number | null } | null;
    householdSize: number;
    offline: boolean;
  };
  place: ActPlace | null;
  students: ActStudent[];
  decision: {
    status: string;
    byName: string | null;
    auto: boolean;
    at: string | null;
    note: string | null;
  };
  addressFull: boolean;
  photos: { id: string; capturedAt: string | null }[] | null;
};

const sealed = (v: unknown, aad: string): string | null => (typeof v === "string" ? openSealed(v, aad) : null);

const GEO_ADDR_AAD = "visits.geo_address_enc";
const G = globalThis as unknown as { __actGeoFailures?: Map<string, number> };
const geoFailures = (G.__actGeoFailures ??= new Map());

/** D-127: Yandex Geocoder kaliti — FAQAT integratsiya (`integration_secrets['yandex.geocoder']`); env zaxirasi yo'q. */
export async function geocoderKey(): Promise<string | null> {
  const [r] = rowsOf(await db.execute(sql`select sealed from integration_secrets where key = 'yandex.geocoder' limit 1`));
  const k = sealed(r?.sealed, "integration:yandex.geocoder")?.trim();
  return k || null;
}

/** Tashrif nuqtasi manzili: kesh (`visits.geo_address_*`) → kalit bo'lsa bir marta Yandex Geocoder. Xatoda jim. */
async function pointAddress(subject: string, visitId: string, lat: number, lng: number, enc: unknown, at: unknown): Promise<PointAddress> {
  return resolvePlaceAddress(lat, lng, {
    cached: {
      text: sealed(enc, GEO_ADDR_AAD),
      at: at ? new Date(at as string) : null,
    },
    loadKey: geocoderKey,
    fetchImpl: fetch as unknown as FetchLike,
    failures: geoFailures,
    failKey: subject,
    save: async (text) => {
      const v = text ? seal(text, GEO_ADDR_AAD) : null;
      // Xonadon tashrifi — GPS umumiy: bir xil nuqtali barcha qatorlarga bir marta.
      await db.execute(sql`update visits set geo_address_enc = ${v}, geo_address_at = now()
        where coalesce(household_id, id) = ${subject}::uuid and geo_address_at is null
          and (id = ${visitId}::uuid or (geo_lat = ${lat} and geo_lng = ${lng}))`);
    },
  });
}

/** Akt ko'rinishi (scope: `visits.read`; akt yo'q, lekin qabul qilingan → shu yerda beriladi). */
export async function getActView(actor: Actor, visitId: string, meta: RequestMeta = {}): Promise<ActView> {
  requirePermission(actor, "visits.read");
  // Lazy: service ↔ review ↔ acts ↔ files import sikli bo'lmasin.
  const { loadVisitRow } = await import("./service");
  const { canViewSensitive, listVisitFiles } = await import("./files");
  const v = await loadVisitRow(actor, visitId);
  const subject = (v.householdId as string | null) ?? (v.id as string);
  const load = async () =>
    rowsOf(
      await db.execute(sql`
      select v.id, v.student_id, s.full_name, g.name group_name, v.review_status, v.deleted_at, v.reviewed_by, v.reviewed_at, v.review_note, v.auto_approved,
             v.geo_address_enc, v.geo_address_at,
             (select u.name from users u where u.id = v.reviewed_by) reviewer, sl.address_enc living_addr, s.current_address_enc hemis_addr,
             (select c.name->>'uz' from classifiers c where c.classifier = 'h_soato' and c.code = sl.province_code) living_prov,
             (select c.name->>'uz' from classifiers c where c.classifier = 'h_soato' and c.code = sl.district_code) living_dist,
             (select c.name->>'uz' from classifiers c where c.classifier = 'h_soato' and c.code = coalesce(left(s.current_district_code, 4), s.province_code)) hemis_prov,
             (select c.name->>'uz' from classifiers c where c.classifier = 'h_soato' and c.code = coalesce(s.current_district_code, s.district_code)) hemis_dist
        from visits v join students s on s.id = v.student_id left join groups g on g.id = s.group_id
        left join student_living sl on sl.student_id = s.id
       where coalesce(v.household_id, v.id) = ${subject}::uuid
       order by (v.id = ${v.id as string}::uuid) desc, s.full_name`),
    );
  const rows = await load();
  const alive = rows.filter((r) => !r.deleted_at);
  const approved = alive.filter((r) => r.review_status === "approved");
  let [act] = await db.select().from(visitActs).where(eq(visitActs.subjectKey, subject)).limit(1);
  if (!act && approved.length) {
    await ensureVisitActs(approved.map((r) => String(r.id)));
    [act] = await db.select().from(visitActs).where(eq(visitActs.subjectKey, subject)).limit(1);
  }
  const full = canViewSensitive(actor, v);
  const self = rows[0];
  const statusLabel: Record<string, string> = {
    approved: "Qabul qilingan",
    pending: "Ko'rib chiqilmoqda",
    rejected: "Rad etilgan",
  };
  const fac = rowsOf(await db.execute(sql`select coalesce(d.name->>'uz', d.code) nm from departments d where d.id = ${(v.facultyId as string | null) ?? null}::uuid`));
  const filesView = full ? await listVisitFiles(actor, v.id as string).catch(() => null) : null;
  const geo =
    v.geoLat != null && v.geoLng != null
      ? {
          lat: Number(v.geoLat),
          lng: Number(v.geoLng),
          accuracyM: (v.geoAccuracyM as number | null) ?? null,
        }
      : null;
  const sg = v.studentGeoLat != null && v.studentGeoLng != null ? { lat: Number(v.studentGeoLat), lng: Number(v.studentGeoLng) } : null;
  let place: ActPlace | null = null;
  if (geo) {
    // Geokoder faqat berilgan akt uchun (qabul qilinmagan tashrif koordinatasi tashqariga yuborilmaydi).
    const pa: PointAddress = act ? await pointAddress(subject, v.id as string, geo.lat, geo.lng, self?.geo_address_enc, self?.geo_address_at) : { status: "not_found", text: null };
    const text = pa.text ? (full ? pa.text : shortAddress(pa.text)) : null;
    place = {
      lat: geo.lat,
      lng: geo.lng,
      decimal: formatDecimal(geo.lat, geo.lng),
      dms: formatDms(geo.lat, geo.lng),
      accuracyM: geo.accuracyM,
      takenAt: v.geoTakenAt ? new Date(v.geoTakenAt as string | Date).toISOString() : null,
      distanceKm: sg ? distanceKm1(geo, sg) : null,
      yandexUrl: openInYandexHref(geo),
      widgetUrl: widgetSrc([{ lat: geo.lat, lng: geo.lng, label: "Tashrif", tone: "visit" }]),
      pointAddress: {
        status: pa.status,
        text,
        note: pa.status === "ok" ? null : act ? POINT_ADDRESS_NOTE[pa.status] : "Manzil akt berilgandan keyin aniqlanadi",
        shortened: !!pa.text && !full,
      },
    };
  }
  const view: ActView = {
    act: act
      ? {
          number: act.number,
          code: actCode(act.verifyNonce),
          createdAt: act.createdAt.toISOString(),
        }
      : null,
    status: approved.length ? "valid" : "void",
    missingReason: act ? null : "Akt tashrif qabul qilingandan keyin beriladi",
    visit: {
      id: v.id as string,
      visitedAt: (v.visitedAt as Date).toISOString(),
      kind: v.kind as string,
      tutorName: v.tutorName as string,
      facultyName: (fac[0]?.nm as string | undefined) ?? null,
      geo,
      householdSize: alive.length,
      offline: v.offlineRecordedAt != null,
    },
    place,
    students: rows.map((r) => {
      const a = resolveAddress(
        {
          living: sealed(r.living_addr, "student_living.address_enc"),
          hemis: sealed(r.hemis_addr, "students.current_address_enc"),
          livingRegion: {
            province: r.living_prov as string | null,
            district: r.living_dist as string | null,
          },
          hemisRegion: {
            province: r.hemis_prov as string | null,
            district: r.hemis_dist as string | null,
          },
        },
        full,
      );
      return {
        visitId: String(r.id),
        fullName: String(r.full_name),
        groupName: (r.group_name as string | null) ?? null,
        status: r.deleted_at ? "O'chirilgan" : (statusLabel[String(r.review_status)] ?? String(r.review_status)),
        address: a.text,
        addressSource: a.source,
        addressSourceLabel: a.source ? ADDRESS_SOURCE_LABEL[a.source] : null,
      };
    }),
    decision: {
      status: String(self?.review_status ?? v.reviewStatus),
      byName: (self?.reviewer as string | null) ?? null,
      auto: self?.auto_approved === true,
      at: self?.reviewed_at ? new Date(self.reviewed_at as string).toISOString() : null,
      note: (self?.review_note as string | null) ?? null,
    },
    addressFull: full,
    photos: filesView?.canView ? filesView.items.filter((f) => f.kind === "photo").map((f) => ({ id: f.id, capturedAt: f.takenAt })) : null,
  };
  await audit(
    actor,
    {
      action: "visit.act_doc.view",
      entity: "visit",
      entityId: v.id as string,
      facultyId: (v.facultyId as string | null) ?? null,
      after: { number: view.act?.number ?? null, status: view.status },
    },
    meta,
  );
  return view;
}

export type ActVerification = {
  number: string;
  date: string;
  status: ActStatus;
  facultyName: string | null;
};

/** Ochiq tekshirish: imzo → nonce → akt. PII yo'q. */
export async function verifyAct(code: string): Promise<ActVerification | null> {
  const nonce = verifyActCode(code);
  if (!nonce) return null;
  const [a] = rowsOf(
    await db.execute(sql`
    select a.number, a.subject_key, (select coalesce(d.name->>'uz', d.code) from departments d where d.id = a.faculty_id) faculty,
           (select min(v.visited_at) from visits v where coalesce(v.household_id, v.id) = a.subject_key) visited_at,
           exists (select 1 from visits v where coalesce(v.household_id, v.id) = a.subject_key and v.deleted_at is null and v.review_status = 'approved') ok
      from visit_acts a where a.verify_nonce = ${nonce} limit 1`),
  );
  if (!a) return null;
  const day = a.visited_at
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Tashkent",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(a.visited_at as string))
    : "";
  return {
    number: String(a.number),
    date: day,
    status: a.ok === true ? "valid" : "void",
    facultyName: (a.faculty as string | null) ?? null,
  };
}

/** Tashrif bo'yicha akt raqami (ro'yxat/modal havolasi uchun). */
export async function actNumberOf(visitId: string): Promise<string | null> {
  const id = assertUuid(visitId);
  const r = rowsOf(await db.execute(sql`select a.number from visits v join visit_acts a on a.subject_key = coalesce(v.household_id, v.id) where v.id = ${id}::uuid limit 1`));
  return r[0] ? String(r[0].number) : null;
}

/**
 * D-127: ro'yxatlar uchun akt raqamlari (bitta so'rov): qabul qilingan tashrif → uning subyekti (xonadon yoki o'zi) akti.
 * Xonadonning har bir qabul qilingan qatori o'sha bitta akt raqamini oladi.
 */
export async function actNumbersFor(visitIds: string[]): Promise<Record<string, string>> {
  const ids = [...new Set(visitIds)].filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  if (!ids.length) return {};
  const res = await db.execute(sql`select v.id, a.number from visits v join visit_acts a on a.subject_key = coalesce(v.household_id, v.id)
    where v.id in (${sql.join(
      ids.map((x) => sql`${x}::uuid`),
      sql`, `,
    )}) and v.review_status = 'approved'`);
  return Object.fromEntries(rowsOf(res).map((r) => [String(r.id), String(r.number)]));
}
