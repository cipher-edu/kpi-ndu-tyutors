import type { Metadata } from "next";
import Link from "next/link";
import { requirePageUser } from "@/server/auth";
import { assignableStudents, CAPTURE_SCOPE_NEW, HOUSEHOLD_MAX, householdSuggestions, issueCaptureToken, livingOptions, visitPhotoRequired, VISIT_TEXT_MAX } from "@/server/visits";
import { yandexMapsKey } from "@/server/settings";
import { cspNonce } from "@/server/security/nonce";
import { uploadMaxBytes } from "@/server/kpi/files";
import { EmptyState, PageHeader } from "@/components/ui";
import { one, type SearchParams } from "@/components/tutors/list";
import { VisitForm } from "@/components/visits/VisitForm";
import { tashkentLocal } from "@/components/visits/time";
import { createVisitAction } from "./actions";
import { OfflineQueuePanel } from "@/components/visits/offline/OfflineQueuePanel";
import { studentsWithoutLivingGeo } from "@/server/living";

export const metadata: Metadata = { title: "Tashrif qo'shish" };
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;


/**
 * `/visits/new` (D-94, W1-F2-07) — tyutor o'ziga biriktirilgan talabaga tashrif kiritadi. Ruxsat `visits.create`
 * (faqat tyutor roli) — aks holda 404. `?student=<id>` — "Talabalarim" ro'yxatidan oldindan tanlash.
 */
export default async function NewVisitPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePageUser("visits.create", "/visits/new");
  const sp = await searchParams;
  const back = (
    <Link href="/visits" className="text-sm font-medium text-link hover:underline">
      ← Tashriflarim
    </Link>
  );
  const header = <PageHeader title="Tashrif qo'shish" description="Tashrif joyida turib kiriting: joylashuv qurilma GPS'idan olinadi, suratlar faqat ilova ichidagi jonli kameradan. Tashrifni 24 soat ichida tahrirlash mumkin." meta={back} />;
  if (!ctx.tutorId) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState variant="forbidden" title="Tyutor profili topilmadi" description="Tashrif faqat HEMIS'dagi tyutor profiliga bog'langan akkaunt bilan kiritiladi. Administratorga murojaat qiling." />
      </div>
    );
  }
  const [students, living, mapsKey, photoRequired, nonce, suggestions] = await Promise.all([
    assignableStudents(ctx),
    livingOptions(),
    yandexMapsKey(),
    visitPhotoRequired(),
    cspNonce(),
    householdSuggestions(ctx).catch(() => ({})),
  ]);
  // D-125: yashash nuqtasi hali yo'q talabalar (birinchi tashrifda GPS nuqtasini manzil sifatida saqlash taklifi).
  const livingGeoMissing = [...(await studentsWithoutLivingGeo(students.map((s) => s.id)).catch(() => new Set<string>()))];
  if (!students.length) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState
          title="Sizga talabalar biriktirilmagan"
          description="Tashrif faqat biriktirilgan talabaga kiritiladi. Biriktirish HEMIS'dan sinxronlanadi — ro'yxat bo'sh bo'lsa, dekanat yoki administratorga murojaat qiling."
        />
      </div>
    );
  }
  const pre = one(sp, "student");
  // D-126: "Bugungi marshrut"dan — xonadon talabalari (`?household=id,id`), faqat o'z talabalari.
  const hh = (one(sp, "household") ?? "")
    .split(",")
    .filter((x) => UUID_RE.test(x) && x !== pre && students.some((s) => s.id === x))
    .slice(0, HOUSEHOLD_MAX);
  const now = new Date();
  return (
    <div className="flex flex-col gap-6">
      {header}
      <OfflineQueuePanel userId={ctx.userId} />
      <VisitForm
        action={createVisitAction}
        students={students}
        defaultStudentId={pre && UUID_RE.test(pre) && students.some((s) => s.id === pre) ? pre : undefined}
        nowLocal={tashkentLocal(now)}
        minLocal={tashkentLocal(new Date(now.getTime() - 30 * 24 * 3600_000 + 60 * 60_000))}
        textMax={VISIT_TEXT_MAX}
        living={living}
        mapsKey={mapsKey}
        nonce={nonce}
        photoRequired={photoRequired}
        maxBytes={uploadMaxBytes()}
        captureToken={issueCaptureToken(ctx.userId, CAPTURE_SCOPE_NEW, now)}
        // D-126: internetsiz bir nechta tashrif uchun zaxira token'lar (har biri 24 soat; nonce har tashrifda boshqa).
        spareCaptureTokens={Array.from({ length: 4 }, () => issueCaptureToken(ctx.userId, CAPTURE_SCOPE_NEW, now))}
        userId={ctx.userId}
        defaultHousehold={hh.length ? hh : undefined}
        householdSuggestions={suggestions}
        householdMax={HOUSEHOLD_MAX}
        livingGeoMissing={livingGeoMissing}
      />
    </div>
  );
}
