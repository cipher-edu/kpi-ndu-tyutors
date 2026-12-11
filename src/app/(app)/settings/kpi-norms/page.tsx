import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { canManageKpiNorms, getAppealSettings, getNormsMatrix } from "@/server/kpi";
import { Alert, Button, Card, cn, controlClasses, Icon, LinkTabs, PageHeader } from "@/components/ui";
import { KpiNormsEditor } from "@/components/kpi/norms/KpiNormsEditor";
import { saveNormsAction, saveSettingsAction } from "./actions";

export const metadata: Metadata = { title: "KPI bajarish normalari" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) || undefined;
const field = cn(controlClasses, "h-9 w-full min-w-0 px-2.5 text-sm text-fg");

/**
 * `/settings/kpi-norms` (D-123) — har mezon bo'yicha HAR CHORAK kerakli ko'rsatkich va ball qoidasi (nizom — faol A-model,
 * ish beruvchi — B-model). Normalar davr darajasida (`kpi_period_norms`), nashr qilingan model o'zgarmaydi; maksimal ball qulf.
 * Ruxsat — `kpi.models.manage` (aks holda 404).
 */
export default async function KpiNormsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/settings/kpi-norms");
  if (!canManageKpiNorms(ctx)) notFound();
  const sp = await searchParams;
  const part = one(sp, "part") === "B" ? "B" : "A";
  const [mx, appeals] = await Promise.all([getNormsMatrix(ctx, { year: one(sp, "year"), part }), getAppealSettings()]);
  const msg = one(sp, "msg");
  const err = one(sp, "err");
  const yq = mx.year ? `&year=${encodeURIComponent(mx.year.key)}` : "";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="KPI bajarish normalari"
        description="Har mezon bo'yicha har chorakda qancha bajarilishi kerak va ball qanday beriladi. Maksimal ball nizom bo'yicha qat'iy — o'zgarmaydi. Normalar nashr qilingan modelni buzmaydi: chorak normasi bo'lsa — u, bo'lmasa — model qoidasi. Har o'zgarish audit jurnaliga yoziladi."
      />
      {msg ? <Alert tone="success">{msg}</Alert> : null}
      {err ? <Alert tone="danger" title="Saqlanmadi">{err}</Alert> : null}

      <Card
        title="Normalar"
        subtitle="Yopilgan/arxiv choraklar — faqat o'qish. Natija keyingi qayta hisoblashda (KPI → Natijalar) yangi normalar bilan hisoblanadi."
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <LinkTabs
              aria-label="Model"
              variant="pill"
              overflow="wrap"
              value={part}
              items={[
                { id: "A", label: "Vazirlik nizomi (501-son buyruq)", href: `/settings/kpi-norms?part=A${yq}` },
                { id: "B", label: "Ish beruvchi mezonlari", href: `/settings/kpi-norms?part=B${yq}` },
              ]}
            />
            {mx.years.length > 1 ? (
              <form method="get" className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="part" value={part} />
                <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
                  O&apos;quv yili
                  <select name="year" defaultValue={mx.year?.key ?? ""} className={field}>
                    {mx.years.map((y) => (
                      <option key={y.key} value={y.key}>
                        {y.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Button type="submit" size="sm" variant="secondary">
                  Ko&apos;rsatish
                </Button>
              </form>
            ) : mx.year ? (
              <p className="m-0 text-sm text-fg">{mx.year.name}</p>
            ) : null}
          </div>
          {mx.model ? (
            <p className="m-0 flex flex-wrap items-center gap-1 text-xs text-muted">
              <Icon name="lock" size={12} /> Model: <span className="text-fg">{mx.model.label}</span>
              {!mx.model.attached ? <span>— hali choraklarga biriktirilmagan (KPI → Davrlar)</span> : null}
            </p>
          ) : null}
          {!mx.year ? (
            <Alert tone="info">KPI choraklari hali yaratilmagan (KPI → Davrlar). Normalar chorak davrlariga bog&apos;lanadi.</Alert>
          ) : !mx.model ? (
            <Alert tone="info">
              {part === "B" ? (
                <>
                  Ish beruvchi modeli hali nashr qilinmagan. <Link className="text-link underline" href="/kpi/models">KPI → Modellar</Link> bo&apos;limida yarating va nashr qiling.
                </>
              ) : (
                "Nizom modeli (A) topilmadi."
              )}
            </Alert>
          ) : (
            <KpiNormsEditor
              key={`${part}-${mx.year.key}`}
              action={saveNormsAction}
              part={part}
              year={mx.year.key}
              quarters={mx.quarters.map((q) => ({ id: q.id, no: q.no, name: q.name, status: q.status, locked: q.locked }))}
              blocks={mx.blocks}
              initial={mx.cells}
              available={mx.available}
            />
          )}
          <details className="text-xs text-muted">
            <summary className="cursor-pointer text-link">Ball qoidalari qanday ishlaydi</summary>
            <ul className="m-0 mt-2 list-disc pl-5">
              <li><b>Proporsional</b> — ball = maks × min(1, bajarildi / kerak). Normaga yetsa — to&apos;liq ball.</li>
              <li><b>Pog&apos;onali</b> — &quot;ko&apos;rsatkich:ball&quot; juftliklari (masalan 1:2, 3:4, 5:6); eng yuqori yetilgan pog&apos;ona bali.</li>
              <li><b>Ha / yo&apos;q</b> — bajarildi ≥ kerak bo&apos;lsa to&apos;liq ball, aks holda 0.</li>
              <li><b>Birlik × ball</b> — har birlik uchun ball, chegara (≤ maksimal ball) bilan.</li>
              <li><b>Komissiya bahosi</b> mezonlarida norma maslahat xarakterida: baholash oynasida &quot;kerak N · tyutor ko&apos;rsatkichi M&quot; va (sozlama yoqilgan bo&apos;lsa) tavsiya ball ko&apos;rsatiladi; yakuniy ballni komissiya qo&apos;yadi.</li>
              <li>So&apos;rovnoma va raqobat mezonlariga norma qo&apos;llanmaydi.</li>
            </ul>
          </details>
        </div>
      </Card>

      <Card title="Baholash va e'tiroz sozlamalari">
        <form action={saveSettingsAction} className="flex flex-col gap-4">
          <input type="hidden" name="part" value={part} />
          <input type="hidden" name="year" value={mx.year?.key ?? ""} />
          <label className="flex items-start gap-2 text-sm text-fg">
            <input type="checkbox" name="suggestScore" defaultChecked={mx.settings.suggestScore} className="mt-1" />
            <span>
              Komissiya baholash oynasida tavsiya ball ko&apos;rsatilsin
              <span className="block text-xs text-muted">Norma va tyutor ko&apos;rsatkichi bo&apos;yicha hisoblanadi (faqat mezon normasida belgilangan bo&apos;lsa).</span>
            </span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
              E&apos;tiroz berish muddati, kun
              <input type="number" name="fileDays" min={1} max={60} step={1} required defaultValue={appeals.fileDays} className={field} />
              <span>Yakuniy natija e&apos;lon qilingandan (davr yopilgandan) keyin, kalendar kun. Standart — 5.</span>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
              Komissiya raisi ko&apos;rib chiqish muddati, kun
              <input type="number" name="decideDays" min={1} max={60} step={1} required defaultValue={appeals.decideDays} className={field} />
              <span>E&apos;tiroz yuborilgandan keyin, kalendar kun. O&apos;tsa — navbatda ogohlantirish. Standart — 5.</span>
            </label>
          </div>
          <div>
            <Button type="submit" variant="primary" iconLeft="check">
              Sozlamalarni saqlash
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
