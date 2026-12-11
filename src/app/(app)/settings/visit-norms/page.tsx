import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { canManageNorms, getAutoApproveSettings, getNormMatrix, getVisitNormSettings, normCodeOptions, type NormCategoryDto } from "@/server/visits";
import { Alert, Badge, Button, Card, cn, controlClasses, PageHeader } from "@/components/ui";
import { NormMatrixForm } from "@/components/visits/NormMatrixForm";
import { createCategoryAction, deleteCategoryAction, moveCategoryAction, reevaluateAction, saveMatrixAction, saveSettingsAction, updateCategoryAction } from "./actions";

export const metadata: Metadata = { title: "Tashrif normalari" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) || undefined;
const field = cn(controlClasses, "h-9 w-full min-w-0 px-2.5 text-sm text-fg");

function Check({ name, label, defaultChecked, hint }: { name: string; label: string; defaultChecked: boolean; hint?: string }) {
  return (
    <label className="flex items-start gap-2 text-sm text-fg">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-1" />
      <span>
        {label}
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

function CategoryFields({ c, acc, liv }: { c?: NormCategoryDto; acc: { code: string; name: string }[]; liv: { code: string; name: string }[] }) {
  const m = c?.match ?? {};
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="flex min-w-0 flex-col gap-1 text-xs text-muted sm:col-span-2">
        Nomi
        <input name="name" required minLength={2} maxLength={80} defaultValue={c?.name ?? ""} className={field} />
      </label>
      <fieldset className="m-0 flex flex-col gap-1 rounded-control border border-line p-2">
        <legend className="px-1 text-xs text-muted">HEMIS turar joy turi</legend>
        {acc.length ? (
          acc.map((o) => (
            <label key={o.code} className="inline-flex items-center gap-2 text-sm text-fg">
              <input type="checkbox" name="accommodation" value={o.code} defaultChecked={!!m.accommodation?.includes(o.code)} />
              {o.name}
            </label>
          ))
        ) : (
          <span className="text-xs text-subtle">Klassifikator sinxronlanmagan</span>
        )}
      </fieldset>
      <fieldset className="m-0 flex flex-col gap-1 rounded-control border border-line p-2">
        <legend className="px-1 text-xs text-muted">Hudud (HEMIS yashash holati / ERP belgisi)</legend>
        {liv.map((o) => (
          <label key={o.code} className="inline-flex items-center gap-2 text-sm text-fg">
            <input type="checkbox" name="livingStatus" value={o.code} defaultChecked={!!m.livingStatus?.includes(o.code)} />
            {o.name}
          </label>
        ))}
      </fieldset>
      <Check name="fallback" label="Qolganlar (hech bir kategoriyaga tushmagan talabalar)" defaultChecked={!!m.fallback} hint="Belgilansa, yuqoridagi shartlar e'tiborga olinmaydi." />
      <Check name="active" label="Faol" defaultChecked={c ? c.active : true} />
    </div>
  );
}

function matchText(c: NormCategoryDto, acc: Map<string, string>, liv: Map<string, string>): string {
  if (c.match.fallback) return "Qolgan barcha talabalar (ma'lumot yo'q yoki boshqa kategoriyaga tushmagan)";
  const parts: string[] = [];
  if (c.match.accommodation?.length) parts.push(`Turar joy: ${c.match.accommodation.map((x) => acc.get(x) ?? x).join(", ")}`);
  if (c.match.livingStatus?.length) parts.push(`Hudud: ${c.match.livingStatus.map((x) => liv.get(x) ?? x).join(", ")}`);
  return parts.join(" yoki ") || "—";
}

/**
 * `/settings/visit-norms` (D-120) — admin: tashrif kategoriyalari va ustuvorligi, kategoriya × chorak normalari, ball
 * (to'liq ball chegarasi, bir nechta kategoriya, Σ norma = 0) va avto-qabul sozlamalari. Ruxsat — `settings.manage` yoki
 * `kpi.models.manage` (aks holda 404).
 */
export default async function VisitNormsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/settings/visit-norms");
  if (!canManageNorms(ctx)) notFound();
  const sp = await searchParams;
  const [settings, review, matrix, codes] = await Promise.all([getVisitNormSettings(), getAutoApproveSettings(), getNormMatrix(one(sp, "year")), normCodeOptions()]);
  const accMap = new Map(codes.accommodation.map((o) => [o.code, o.name]));
  const livMap = new Map(codes.livingStatus.map((o) => [o.code, o.name]));
  const msg = one(sp, "msg");
  const err = one(sp, "err");
  const year = matrix.year;
  const cats = matrix.categories;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Tashrif normalari"
        description="Talabalar toifasi bo'yicha har chorakda necha marta tashrif majburiy, KPI (501 · V.c) bali qanday hisoblanadi va tashriflar qachon avtomatik qabul qilinadi. Har o'zgarish audit jurnaliga yoziladi."
      />
      {msg ? <Alert tone="success">{msg}</Alert> : null}
      {err ? <Alert tone="danger" title="Saqlanmadi">{err}</Alert> : null}

      <Card title="Normalar matritsasi" subtitle="Kategoriya × chorak: talabaga chorakda majburiy tashriflar soni. Yopilgan choraklar o'zgarmaydi.">
        <div className="flex flex-col gap-4">
          {matrix.years.length > 1 ? (
            <form method="get" className="flex flex-wrap items-end gap-2">
              <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
                O&apos;quv yili
                <select name="year" defaultValue={year?.key ?? ""} className={field}>
                  {matrix.years.map((y) => (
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
          ) : year ? (
            <p className="m-0 text-sm text-fg">{year.name}</p>
          ) : null}
          {!year ? (
            <Alert tone="info">KPI choraklari hali yaratilmagan (KPI → Davrlar). Normalar chorak davrlariga bog&apos;lanadi.</Alert>
          ) : !cats.length ? (
            <Alert tone="info">Avval kamida bitta kategoriya qo&apos;shing.</Alert>
          ) : (
            <NormMatrixForm
              action={saveMatrixAction}
              year={year.key}
              quarters={year.quarters.map((q) => ({ id: q.id, no: q.no, name: q.name, locked: q.locked, status: q.status }))}
              categories={cats.map((c) => ({ id: c.id, name: c.name, active: c.active }))}
              initial={matrix.cells}
            />
          )}
        </div>
      </Card>

      <Card title="Kategoriyalar va ustuvorlik" subtitle="Talaba kategoriyaga HEMIS turar joy turi yoki hududi (ERP'da qo'lda belgilangan hudud HEMIS'dan ustun) bo'yicha tushadi. Tartib — ustuvorlik (yuqoridagi birinchi).">
        <div className="flex flex-col gap-3">
          <ol className="m-0 flex list-none flex-col gap-2 p-0" data-testid="norm-categories">
            {cats.map((c, i) => (
              <li key={c.id} className="rounded-card border border-line p-3">
                <div className="flex flex-wrap items-start gap-3">
                  <span className="te-num w-6 shrink-0 text-sm text-subtle">{i + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 flex flex-wrap items-center gap-2 text-sm font-medium text-fg">
                      {c.name}
                      {!c.active ? <Badge tone="neutral" size="sm">nofaol</Badge> : null}
                      {c.match.fallback ? <Badge tone="info" size="sm">qolganlar</Badge> : null}
                    </p>
                    <p className="m-0 mt-0.5 text-xs text-muted">{matchText(c, accMap, livMap)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <form action={moveCategoryAction}>
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="dir" value="up" />
                      <button type="submit" className="rounded px-2 py-1 text-xs text-link hover:underline disabled:opacity-40" disabled={i === 0} aria-label={`${c.name}: yuqoriga`}>
                        ↑
                      </button>
                    </form>
                    <form action={moveCategoryAction}>
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="dir" value="down" />
                      <button type="submit" className="rounded px-2 py-1 text-xs text-link hover:underline disabled:opacity-40" disabled={i === cats.length - 1} aria-label={`${c.name}: pastga`}>
                        ↓
                      </button>
                    </form>
                  </div>
                </div>
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs text-link">Tahrirlash</summary>
                  <form action={updateCategoryAction} className="mt-2 flex flex-col gap-3">
                    <input type="hidden" name="id" value={c.id} />
                    <CategoryFields c={c} acc={codes.accommodation} liv={codes.livingStatus} />
                    <div>
                      <Button type="submit" size="sm" variant="primary">
                        Saqlash
                      </Button>
                    </div>
                  </form>
                  <form action={deleteCategoryAction} className="mt-3 flex flex-wrap items-center gap-2 border-t border-line-subtle pt-3">
                    <input type="hidden" name="id" value={c.id} />
                    <label className="inline-flex items-center gap-2 text-xs text-muted">
                      <input type="checkbox" required /> O&apos;chirishni tasdiqlayman (yopilgan choraklar tarixi saqlanadi)
                    </label>
                    <Button type="submit" size="sm" variant="danger">
                      O&apos;chirish
                    </Button>
                  </form>
                </details>
              </li>
            ))}
          </ol>
          <details className="rounded-card border border-dashed border-line p-3">
            <summary className="cursor-pointer text-sm font-medium text-link">+ Kategoriya qo&apos;shish</summary>
            <form action={createCategoryAction} className="mt-3 flex flex-col gap-3">
              <CategoryFields acc={codes.accommodation} liv={codes.livingStatus} />
              <div>
                <Button type="submit" size="sm" variant="primary">
                  Qo&apos;shish
                </Button>
              </div>
            </form>
          </details>
        </div>
      </Card>

      <Card title="Ball va avto-qabul sozlamalari">
        <form action={saveSettingsAction} className="flex flex-col gap-5">
          <fieldset className="m-0 grid gap-4 border-0 p-0 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-medium text-fg">KPI bali (501 · V.c, 12 ball)</legend>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
              To&apos;liq ball chegarasi, %
              <input type="number" name="fullThresholdPct" min={1} max={100} step={1} required defaultValue={settings.fullThresholdPct} className={field} />
              <span>Ball = 12 × min(1, bajarilish / chegara)</span>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
              Talaba bir nechta kategoriyada
              <select name="resolve" defaultValue={settings.resolve} className={field}>
                <option value="max">Eng katta norma (standart)</option>
                <option value="priority">Ustuvorligi yuqori kategoriya</option>
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
              Σ norma = 0 bo&apos;lsa
              <select name="zeroNorm" defaultValue={settings.zeroNorm} className={field}>
                <option value="na">Qo&apos;llanilmaydi, izoh bilan (standart)</option>
                <option value="full">To&apos;liq ball</option>
              </select>
            </label>
            <p className="m-0 text-xs text-muted sm:col-span-3">
              Bajarilish % = Σ min(chorakda qabul qilingan tashriflar, norma) / Σ norma × 100. Faqat <b>qabul qilingan</b> tashriflar; norma 0 bo&apos;lgan talabalar maxrajga kirmaydi.
            </p>
          </fieldset>
          <fieldset className="m-0 grid gap-4 border-0 border-t border-line-subtle p-0 pt-4 sm:grid-cols-3">
            <legend className="mb-2 pt-4 text-sm font-medium text-fg">Avto-qabul (shartlar bajarilsa tashrif darhol qabul qilinadi, aks holda ko&apos;rib chiqishga)</legend>
            <div className="sm:col-span-3">
              <Check name="autoEnabled" label="Avto-qabul yoqilgan" defaultChecked={review.enabled} />
            </div>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
              GPS aniqligi, ≤ m
              <input type="number" name="maxAccuracyM" min={5} max={1000} step={1} required defaultValue={review.maxAccuracyM} className={field} />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
              Talaba manzilidan, ≤ km (&quot;uzoq&quot; chegarasi)
              <input type="number" name="farKm" min={0.1} max={100} step={0.1} required defaultValue={review.farKm} className={field} />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
              Manzil koordinatasi yo&apos;q bo&apos;lsa
              <select name="noStudentGeo" defaultValue={review.noStudentGeo} className={field}>
                <option value="pending">Ko&apos;rib chiqishga (standart)</option>
                <option value="approve">Qabul qilish</option>
              </select>
            </label>
            <Check name="requirePhoto" label="Jonli surat bo'lishi shart (surat majburiy bo'lgan tashriflarda)" defaultChecked={review.requirePhoto} />
            <Check name="requireNoFlags" label="Joylashuv va surat shubhali belgilari bo'lmasligi shart" defaultChecked={review.requireNoFlags} />
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" iconLeft="check">
              Sozlamalarni saqlash
            </Button>
          </div>
        </form>
        <form action={reevaluateAction} className="mt-4 flex flex-wrap items-center gap-2 border-t border-line-subtle pt-4">
          <Button type="submit" size="sm" variant="secondary" iconLeft="refresh">
            Kutilayotgan tashriflarni qayta baholash
          </Button>
          <span className="text-xs text-muted">Inson qarori bo&apos;lmagan tashriflar joriy shartlar bo&apos;yicha qayta tekshiriladi (yopilgan choraklar bundan mustasno).</span>
        </form>
      </Card>
    </div>
  );
}
