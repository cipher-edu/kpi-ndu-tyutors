import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, Button, ButtonLink, EmptyState, LinkTabs, PageHeader, Table, type Column } from "@/components/ui";
import { requirePageUser } from "@/server/auth";
import { aTemplateOptions, hasPublishedB, listModels, listWeightSets, A_TEMPLATES, type ModelSummary, type WeightSetRow } from "@/server/kpi/manage";
import { Flash } from "@/components/kpi-admin/Flash";
import { Field, Section, fmtDate, fmtDateTime, inputCls } from "@/components/kpi-admin/form";
import { activateAction, createAModelAction, createBModelAction, createWeightSetAction, newVersionAction } from "./actions";

export const metadata: Metadata = { title: "KPI modellari" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;


function ModelCard({ m }: { m: ModelSummary }) {
  const latest = m.latestPublished;
  return (
    <article className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-2xs font-medium uppercase tracking-wide text-subtle">{m.part === "A" ? "Vazirlik nizomi · 100 ball" : "Ish beruvchi · 100 ball"}</p>
          <h3 className="text-sm font-semibold text-fg">
            <Link href={`/kpi/models/${m.id}`} className="hover:text-primary hover:underline">{m.name}</Link>
          </h3>
          {m.legalBasis ? <p className="text-xs text-muted">{m.legalBasis}</p> : null}
        </div>
        <div className="flex flex-wrap gap-1">
          {m.isActive ? <Badge tone="success" icon="checkCircle">Faol</Badge> : null}
          {!m.textVerified ? <Badge tone="warning" icon="alert" title="656-qaror rasmiy matni repoda yo'q; oraliqlar ichki hujjat bilan tasdiqlanishi kerak">Matn tasdiqlanmagan</Badge> : null}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <dt className="text-subtle">Amaldagi versiya</dt>
          <dd className="text-fg">{latest ? `v${latest.versionNo} · № ${latest.approvalDocNumber} · ${fmtDate(latest.approvalDocDate)}` : "Nashr qilinmagan"}</dd>
          {latest?.approverName ? <dd className="text-2xs text-muted">Tasdiqlagan: {latest.approverPosition} {latest.approverName}</dd> : null}
          {latest?.approvalDocFileId ? (
            <dd>
              <a className="text-2xs text-link underline" href={`/api/v1/files/${latest.approvalDocFileId}`} target="_blank" rel="noopener">Buyruq fayli (PDF)</a>
            </dd>
          ) : null}
        </div>
        <div>
          <dt className="text-subtle">Qoralama</dt>
          <dd className="text-fg">{m.draft ? `v${m.draft.versionNo}` : "Yo'q"}</dd>
        </div>
      </dl>
      <div className="mt-auto flex flex-wrap gap-2">
        <ButtonLink href={`/kpi/models/${m.id}`} size="sm" variant="secondary">Ochish</ButtonLink>
        {!m.isActive && latest ? (
          <form action={activateAction}>
            <input type="hidden" name="modelId" value={m.id} />
            <Button type="submit" size="sm" variant="primary">Faol qilish</Button>
          </form>
        ) : null}
        {!m.draft ? (
          <form action={newVersionAction}>
            <input type="hidden" name="modelId" value={m.id} />
            <Button type="submit" size="sm" variant="ghost" iconLeft="plus">Yangi versiya</Button>
          </form>
        ) : null}
      </div>
    </article>
  );
}

const W_COLS: Column<WeightSetRow>[] = [
  { id: "name", header: "Nomi", cell: (w) => <span className="font-medium text-fg">{w.name}</span> },
  {
    id: "w",
    header: "wA / wB",
    cell: (w) => (
      <div className="flex items-center gap-2">
        <span className="te-num">{w.wA.toFixed(2)} / {w.wB.toFixed(2)}</span>
        <span className="flex h-2 w-20 overflow-hidden rounded-full bg-line" aria-hidden>
          <span className="bg-primary" style={{ width: `${w.wA * 100}%` }} />
          <span className="bg-info" style={{ width: `${w.wB * 100}%` }} />
        </span>
      </div>
    ),
  },
  { id: "doc", header: "Hujjat №", cell: (w) => <span className="font-mono text-xs">{w.docNumber}</span> },
  { id: "date", header: "Hujjat sanasi", cell: (w) => fmtDate(w.docDate) },
  { id: "by", header: "Kiritgan", cell: (w) => w.approvedByName ?? "—" },
  { id: "periods", header: "Ishlatilgan davrlar", cell: (w) => (w.periods.length ? w.periods.map((p) => p.name).join(", ") : <span className="text-subtle">—</span>) },
  { id: "created", header: "Yaratilgan", cell: (w) => fmtDateTime(w.createdAt) },
];

/** `/kpi/models` — KPI modellari (A — vazirlik nizomi shablondan, B — ichki) va A/B og'irliklar (KP P1, P3). */
export default async function KpiModelsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePageUser("kpi.models.manage", "/kpi/models");
  const sp = await searchParams;
  const tab = sp.tab === "weights" ? "weights" : "models";
  const tabs = (
    <LinkTabs
      aria-label="Modellar bo'limlari"
      value={tab}
      items={[
        { id: "models", label: "Modellar", href: "/kpi/models" },
        { id: "weights", label: "Umumiy ball og'irliklari", href: "/kpi/models?tab=weights" },
      ]}
    />
  );

  if (tab === "weights") {
    const [sets, bReady] = await Promise.all([listWeightSets(), hasPublishedB()]);
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Modellar va mezonlar" description="Ixtiyoriy “Umumiy” ball: Nizom (100) va Ish beruvchi (100) natijalari qaysi nisbatda va qaysi ichki buyruq asosida qo'shiladi. Og'irliklar tanlanmasa — natijalar alohida ko'rsatiladi." tabs={tabs} />
        <Flash sp={sp} />
        <Alert tone="info">Umumiy = Nizom × wA + Ish beruvchi × wB (masalan 0.70 / 0.30). Toifa va ustama faqat Nizom balidan (501-ilova2 §8). To&apos;plam ichki buyruq raqami bilan saqlanadi va o&apos;zgarmaydi; davrga KPI → Davrlar sahifasida biriktiriladi.</Alert>
        <Table
          caption="Og'irliklar to'plamlari"
          columns={W_COLS}
          rows={sets}
          getRowId={(w) => w.id}
          empty={<EmptyState compact icon="layers" title="Hali og'irliklar to'plami yo'q" description="Standart: wA = 1, wB = 0 (faqat A-blok). B-blok ishlatilsa — ichki hujjat raqami bilan to'plam yarating." />}
        />
        <Section title="Yangi to'plam" description="Hujjat raqami majburiy (mehnat huquqi: xodimlar oldindan tanishtiriladi)." id="ws-new">
          {!bReady ? <Alert tone="warning">Ish beruvchi modeli nashr qilinmagan — wB faqat 0 bo&apos;lishi mumkin (wA = 1).</Alert> : null}
          <form action={createWeightSetAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Nomi">
              <input name="name" required maxLength={120} placeholder="Masalan: 2026-2027 o'quv yili" className={inputCls} />
            </Field>
            <Field label="wA (Nizom ulushi)" hint="0.00–1.00, qadam 0.05; wB (ish beruvchi) = 1 − wA">
              <input name="wA" type="number" min={bReady ? 0 : 1} max={1} step={0.05} defaultValue={bReady ? "0.7" : "1"} required className={inputCls} />
            </Field>
            <Field label="Ichki buyruq №">
              <input name="docNumber" required maxLength={40} className={inputCls} />
            </Field>
            <Field label="Hujjat sanasi">
              <input name="docDate" type="date" required className={inputCls} />
            </Field>
            <div className="sm:col-span-2 lg:col-span-4">
              <Button type="submit" variant="primary" iconLeft="plus">Saqlash</Button>
            </div>
          </form>
        </Section>
      </div>
    );
  }

  const [models, templates] = await Promise.all([listModels(), aTemplateOptions()]);
  const freeTemplates = templates.filter((t) => !t.created);
  const hasA = models.some((m) => m.part === "A");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Modellar va mezonlar" description="Qaysi KPI modeli amal qiladi, qaysi hujjat asosida va qaysi versiya qaysi davrda ishlatilgan." tabs={tabs} />
      <Flash sp={sp} />

      {models.length === 0 ? (
        <EmptyState
          icon="layers"
          title="Hali model yaratilmagan"
          description="Avval A-blok (vazirlik nizomi, 100 ball) modelini yarating: mezonlar ro'yxati normativ hujjatdan qat'iy olinadi. Keyin tasdiqlovchi hujjat raqami bilan nashr qilib, faol qiling."
          action={<ButtonLink href="#create" variant="primary" iconLeft="plus">Yaratish</ButtonLink>}
        />
      ) : (
        <>
          {!models.some((m) => m.part === "A" && m.isActive) ? (
            <Alert tone="warning" title="Faol A-model yo'q">Davr ochish uchun A-blok modeli nashr qilingan bo&apos;lishi kerak. Nashrdan keyin &quot;Faol qilish&quot; — yangi davr formasida standart tanlanadi.</Alert>
          ) : null}
          <section aria-labelledby="sec-a" className="flex flex-col gap-3">
            <h2 id="sec-a" className="text-base font-semibold text-fg">Vazirlik nizomi (501-son buyruq)</h2>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {models.filter((m) => m.part === "A").map((m) => (
                <ModelCard key={m.id} m={m} />
              ))}
            </div>
          </section>
          <section aria-labelledby="sec-b" className="flex flex-col gap-3">
            <h2 id="sec-b" className="text-base font-semibold text-fg">Ish beruvchi mezonlari (ichki buyruq)</h2>
            <p className="-mt-2 text-xs text-muted">Vazir buyrug&apos;idan alohida qabul qilinadi: o&apos;z bloklari va mezonlari, jami aniq 100 ball. Nashrda ichki buyruq raqami, sanasi, tasdiqlagan shaxs va buyruq fayli (PDF) majburiy. Natija va reyting alohida (“Ish beruvchi (100)”).</p>
            {models.some((m) => m.part === "B") ? (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {models.filter((m) => m.part === "B").map((m) => (
                  <ModelCard key={m.id} m={m} />
                ))}
              </div>
            ) : (
              <EmptyState compact icon="layers" title="Ish beruvchi modeli hali yo'q" description="Quyidagi formadan yarating." />
            )}
          </section>
        </>
      )}

      <div id="create" className="grid gap-4 lg:grid-cols-2">
        <Section title="Vazirlik nizomi modeli" description="Mezonlar, max ballar, toifalar va modifikatorlar normativ hujjatdan — tahrirlanmaydi (NORMATIVE-SPEC §2–§6)." id="a-new">
          {freeTemplates.length ? (
            <form action={createAModelAction} className="flex flex-col gap-3">
              <Field label="Normativ asos">
                <select name="template" required className={inputCls} defaultValue={freeTemplates[0].code}>
                  {freeTemplates.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.name} — {t.criteria} mezon{t.textVerified ? "" : " (matn tasdiqlanmagan)"}
                    </option>
                  ))}
                </select>
              </Field>
              <details className="rounded-md border border-line-subtle p-3 text-xs">
                <summary className="cursor-pointer font-medium text-fg">Mezonlar ro&apos;yxatini ko&apos;rish</summary>
                {freeTemplates.map((t) => (
                  <div key={t.code} className="mt-2">
                    <p className="font-semibold text-fg">{t.name}</p>
                    <ul className="mt-1 flex flex-col gap-0.5 text-muted">
                      {A_TEMPLATES[t.code].content.blocks.map((b) => (
                        <li key={b.code}>
                          <span className="text-fg">{b.code}. {b.name.uz}</span> — {b.max} ball ({b.criteria.map((c) => `${c.code} ${c.max}`).join(", ")})
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </details>
              <div>
                <Button type="submit" variant="primary" iconLeft="plus">Yaratish</Button>
              </div>
            </form>
          ) : (
            <p className="text-xs text-muted">Barcha normativ modellar yaratilgan. O&apos;zgartirish uchun model sahifasida &quot;Yangi versiya&quot;.</p>
          )}
        </Section>

        <Section title="Yangi ish beruvchi modeli" description="O'z bloklari va mezonlari; jami aniq 100 ball. Qoralama → ichki buyruq bilan nashr → davrga biriktirish." id="b-new">
          <form action={createBModelAction} className="grid gap-3 sm:grid-cols-2">
            <Field label="Model kodi" hint="lotin kichik harf, raqam, _ (masalan: ichki_b)">
              <input name="code" required pattern="[a-z][a-z0-9_]{2,31}" maxLength={32} placeholder="ish_beruvchi" className={inputCls} />
            </Field>
            <Field label="Nomi">
              <input name="name" required maxLength={120} placeholder="Masalan: Universitet ichki mezonlari" className={inputCls} />
            </Field>
            <Field label="Huquqiy asos (ixtiyoriy)" className="sm:col-span-2">
              <input name="legalBasis" maxLength={200} placeholder="Masalan: Rektor buyrug'i № …" className={inputCls} />
            </Field>
            <div className="sm:col-span-2">
              <Button type="submit" variant={hasA ? "primary" : "secondary"} iconLeft="plus">Ish beruvchi modelini yaratish</Button>
            </div>
          </form>
        </Section>
      </div>
    </div>
  );
}
