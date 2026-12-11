import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { ActDocument } from "@/components/visits/ActDocument";
import { loadActDocument } from "@/components/visits/act.server";
import { PrintButton } from "@/app/(print)/reports/print/[key]/PrintButton";

export const metadata: Metadata = { title: "Tashrif akti" };
export const dynamic = "force-dynamic";

/**
 * `/visits/[id]/act` (D-126, D-127) — tashrif akti A4 kitob chop etish sahifasi. Mazmun — umumiy `ActDocument` (ilova ichidagi
 * modal "Akt" tabi bilan bir manba), `variant="print"` (oq qog'oz). Ruxsat `visits.read` (scope), aks holda 404.
 */
export default async function VisitActPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageUser("visits.read", `/visits/${id}/act`);
  const data = await loadActDocument(ctx, id);
  if (!data) notFound();
  return (
    <main className="te-print mx-auto max-w-[820px] bg-white p-4 text-[#111] sm:p-6 print:max-w-none print:p-0">
      <style>{`@page { size: A4 portrait; margin: 14mm 12mm; }
@media print { html, body { background: #fff !important; } .te-print a { color: #111; text-decoration: none; } }`}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#d0d5dd] bg-[#f6f7f9] p-3 print:hidden">
        <Link href={`/visits/${id}?tab=act`} className="text-sm text-[#1d4ed8] hover:underline">
          ← Tashrifga qaytish
        </Link>
        <span className="text-xs text-[#555]">Chop etish oynasida &quot;PDF sifatida saqlash&quot;ni tanlang</span>
        {data.view.act ? <PrintButton /> : null}
      </div>
      <ActDocument view={data.view} verifyUrl={data.verifyUrl} university={data.university} variant="print" />
    </main>
  );
}
