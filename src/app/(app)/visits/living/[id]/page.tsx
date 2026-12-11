import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { getLivingView, livingFormOptions } from "@/server/living";
import { getRiskModel } from "@/server/risk";
import { getStudentDetail } from "@/server/students/registry";
import { PageHeader } from "@/components/ui";
import { LivingForm } from "@/components/students/LivingForm";
import { saveLivingAction } from "@/app/(app)/students/[id]/living-actions";

export const metadata: Metadata = { title: "Yashash joyi (GPS)" };
export const dynamic = "force-dynamic";

/**
 * D-125: talabaning yashash joyini JOYIDA turib to'ldirish — "Hozirgi joyni manzil sifatida belgilash" (GPS ≤ 100 m).
 * `/visits/*` ostida, chunki geolokatsiya ruxsati (Permissions-Policy) va Yandex vidjeti CSP'si faqat shu yo'llarda.
 * Ruxsat: `students.profile_ext.edit` (tyutor — o'z talabasi, admin); scope tashqarisi → 404.
 */
export default async function LivingGpsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageUser("students.profile_ext.edit", `/visits/living/${id}`);
  const v = await getLivingView(ctx, id).catch(() => null);
  const s = v ? await getStudentDetail(ctx, id) : null;
  if (!v || !s || !v.canEdit) notFound();
  const [opts, model] = await Promise.all([livingFormOptions(), getRiskModel()]);
  const e = v.erp;
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <nav aria-label="Yo'l" className="text-sm text-muted">
        <Link href={`/students/${id}#yashash`} className="hover:text-fg hover:underline">
          ← {s.fullName}
        </Link>
      </nav>
      <PageHeader title="Yashash joyi" description={`${s.fullName}${s.groupName ? ` · ${s.groupName}` : ""}. Talaba yashaydigan joyda turib "Hozirgi joyni manzil sifatida belgilash" tugmasini bosing — nuqta qurilma GPS'idan olinadi (aniqlik ≤ 100 m).`} />
      <LivingForm
        action={saveLivingAction}
        studentId={id}
        options={opts}
        rentCodes={model.rentCodes}
        gps
        onSaved={`/students/${id}#yashash`}
        initial={{
          accommodationCode: e?.accommodationCode ?? v.hemis.accommodationCode,
          provinceCode: e?.provinceCode ?? v.hemis.provinceCode,
          districtCode: e?.districtCode ?? v.hemis.districtCode,
          hasAddress: !!e?.hasAddress,
          hasLandlordPhone: !!e?.hasLandlordPhone,
          hasGeo: !!e?.geo,
          updatedAt: e?.updatedAt ?? null,
        }}
      />
    </div>
  );
}
