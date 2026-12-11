import type { Metadata } from "next";
import Link from "next/link";
import { requirePageUser } from "@/server/auth";
import { assignableStudents, VISIT_TEXT_MAX } from "@/server/visits";
import { EmptyState, PageHeader } from "@/components/ui";
import { one, type SearchParams } from "@/components/tutors/list";
import { VisitForm } from "@/components/visits/VisitForm";
import { createVisitAction } from "./actions";

export const metadata: Metadata = { title: "Tashrif qo'shish" };
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Toshkent (UTC+5, yozgi vaqt yo'q) bo'yicha `datetime-local` qiymati. */
function tashkentLocal(d: Date): string {
  return new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 16);
}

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
  const header = <PageHeader title="Tashrif qo'shish" description="Talabaning uyiga, TTJ yoki ijaradagi turar joyiga tashrifingizni kiriting. Tashrifni 24 soat ichida tahrirlash mumkin." meta={back} />;
  if (!ctx.tutorId) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState variant="forbidden" title="Tyutor profili topilmadi" description="Tashrif faqat HEMIS'dagi tyutor profiliga bog'langan akkaunt bilan kiritiladi. Administratorga murojaat qiling." />
      </div>
    );
  }
  const students = await assignableStudents(ctx);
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
  const now = new Date();
  return (
    <div className="flex flex-col gap-6">
      {header}
      <VisitForm
        action={createVisitAction}
        students={students}
        defaultStudentId={pre && UUID_RE.test(pre) && students.some((s) => s.id === pre) ? pre : undefined}
        nowLocal={tashkentLocal(now)}
        minLocal={tashkentLocal(new Date(now.getTime() - 30 * 24 * 3600_000 + 60 * 60_000))}
        textMax={VISIT_TEXT_MAX}
      />
    </div>
  );
}
