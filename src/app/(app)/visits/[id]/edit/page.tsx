import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { getVisit, livingOptions, VISIT_EDIT_EXPIRED, VISIT_TEXT_MAX } from "@/server/visits";
import { Alert, Card, EmptyState, formatNumber, PageHeader } from "@/components/ui";
import { VisitForm } from "@/components/visits/VisitForm";
import { DeleteVisitForm } from "@/components/visits/DeleteVisitForm";
import { tashkentLocal } from "@/components/visits/time";
import { deleteVisitAction, updateVisitAction } from "./actions";

export const metadata: Metadata = { title: "Tashrifni tahrirlash" };
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `/visits/[id]/edit` (D-94, I-QZ10): faqat muallif tyutor (boshqasi → 404), `source=erp`, yaratilgandan 24 soat ichida
 * (aks holda "Tashrifni faqat 24 soat ichida tahrirlash mumkin"). Talaba va joylashuv o'zgarmaydi; o'chirish — sabab bilan.
 */
export default async function EditVisitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageUser("visits.create", `/visits/${id}/edit`);
  if (!UUID_RE.test(id) || !ctx.tutorId) notFound();
  const v = await getVisit(ctx, id).catch((e: unknown) => {
    if ((e as { code?: string })?.code === "NOT_FOUND") notFound();
    throw e;
  });
  if (v.tutorId !== ctx.tutorId) notFound();
  const back = (
    <Link href={`/visits/${v.id}`} className="text-sm font-medium text-link hover:underline">
      ← Tashrif
    </Link>
  );
  const header = <PageHeader title="Tashrifni tahrirlash" description={`${v.studentName}. Tashrifni 24 soat ichida tahrirlash yoki o'chirish mumkin.`} meta={back} />;
  if (!v.canEdit) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState variant="forbidden" title={v.source === "erp" ? VISIT_EDIT_EXPIRED : "Bu tashrifni tahrirlab bo'lmaydi"} description="Xato kiritilgan bo'lsa, dekanat yoki administratorga murojaat qiling." />
      </div>
    );
  }
  const now = new Date();
  const living = await livingOptions();
  const geoLabel = v.geo ? `${v.geo.lat.toFixed(5)}, ${v.geo.lng.toFixed(5)}${v.geo.accuracyM != null ? ` · aniqlik ±${formatNumber(v.geo.accuracyM)} m` : ""}` : null;
  return (
    <div className="flex flex-col gap-6">
      {header}
      <VisitForm
        action={updateVisitAction}
        students={[]}
        nowLocal={tashkentLocal(now)}
        minLocal={tashkentLocal(new Date(now.getTime() - 30 * 24 * 3600_000 + 60 * 60_000))}
        textMax={VISIT_TEXT_MAX}
        living={living}
        edit={{ id: v.id, version: v.version, studentName: v.studentName, visitedAtLocal: tashkentLocal(v.visitedAt), kind: v.kind, result: v.result, note: v.note, geoLabel, livingCheck: v.livingCheck }}
      />
      <Card title="Tashrifni o'chirish" id="delete">
        {/* D-128: o'chirilgan tashrif savatga tushadi; tasdiqlangan/rad etilgan tashrif o'chirilmaydi. */}
        {v.canDelete ? (
          <DeleteVisitForm id={v.id} version={v.version} action={deleteVisitAction} />
        ) : (
          <div data-testid="visit-delete-locked">
            <Alert tone="neutral">Tasdiqlangan/rad etilgan hujjatni o&apos;chirib bo&apos;lmaydi.</Alert>
          </div>
        )}
      </Card>
    </div>
  );
}
