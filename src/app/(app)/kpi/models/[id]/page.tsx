import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Badge, Button, ButtonLink, EmptyState, PageHeader, Progress, Table, type Column } from "@/components/ui";
import { requirePageUser } from "@/server/auth";
import { getVersionDetail, listMetricOptions, type ModelVersionRow } from "@/server/kpi/manage";
import type { CriterionDef } from "@/server/kpi/engine";
import { todayTashkent, UUID_RE } from "@/server/kpi/manage/common";
import { Flash } from "@/components/kpi-admin/Flash";
import { Back, Field, Section, fmtDate, fmtDateTime, inputCls } from "@/components/kpi-admin/form";
import { ConfirmButton } from "@/components/kpi-admin/ConfirmButton";
import { EmployerPublishForm } from "@/components/kpi/models/EmployerPublishForm";
import { activateAction, addBlockAction, addCriterionAction, deleteBlockAction, deleteCriterionAction, deleteDraftAction, newVersionAction, publishAction, updateBlockAction, updateCriterionAction } from "../actions";

export const metadata: Metadata = { title: "KPI modeli" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

const KIND_LABEL: Record<string, string> = {
  manual_scale: "Komissiya bahosi (qadam 0.5)",
  boolean: "Bajarildi / bajarilmadi",
  quantity_capped: "Miqdor × ball (chegara)",
  auto_metric: "Avtomatik metrika (HEMIS/ERP)",
  range: "Oraliqlar",
  survey: "Anonim so'rovnoma",
  competitive: "Raqobat (o'rin)",
};
const ROLE_LABEL: Record<string, string> = { commission: "Komissiya", commission_chair: "Komissiya raisi", leadership: "Rahbariyat", prevention_inspector: "Profilaktika inspektori", dean: "Dekan" };
const VSTATUS = { draft: { t: "Qoralama", tone: "warning" }, published: { t: "Nashr qilingan", tone: "success" }, archived: { t: "Arxiv", tone: "neutral" } } as const;

function ruleText(c: CriterionDef): string {
  switch (c.kind) {
    case "auto_metric":
      return c.config.transform === "linear_to_threshold" ? `${c.config.metric}: chiziqli, ${c.config.threshold} → ${c.max}` : `${c.config.metric}: oraliqlar (${c.config.ranges?.length ?? 0})`;
    case "quantity_capped":
      return `${c.config.perUnit} ball × ${c.config.unit.uz}, chegara ${c.config.cap}`;
    case "survey":
      return `1–5, ≥ ${c.config.minRespondents} javob, ≥ ${Math.round(c.config.minShare * 100)}%`;
    case "range":
      return `${c.config.ranges.length} oraliq`;
    case "manual_scale":
      return `0…${c.max}, qadam ${c.config.step}`;
    case "boolean":
      return `tasdiqlansa ${c.max}`;
    default:
      return "—";
  }
}

function CriterionFields({ c, metrics, blocks, blockId, sum }: { c?: CriterionDef; metrics: { key: string; label: string }[]; blocks: { id: string; label: string }[]; blockId?: string; sum: boolean }) {
  const cfg = (c?.config ?? {}) as Record<string, unknown>;
  return (
    <>
      <Field label="Kod">
        <input name="code" required maxLength={16} defaultValue={c?.code ?? ""} placeholder="B1" className={inputCls} />
      </Field>
      <Field label="Mezon nomi" className="sm:col-span-2 lg:col-span-3">
        <input name="name" required maxLength={200} defaultValue={c?.name.uz ?? ""} className={inputCls} />
      </Field>
      <Field label="Hisoblash turi">
        <select name="kind" defaultValue={c?.kind ?? "manual_scale"} className={inputCls}>
          {(["manual_scale", "boolean", "quantity_capped", "auto_metric"] as const).map((k) => (
            <option key={k} value={k}>{KIND_LABEL[k]}</option>
          ))}
        </select>
      </Field>
      <Field label="Max ball" hint="qadam 0.5">
        <input name="max" type="number" min={0.5} max={100} step={0.5} required defaultValue={c?.max ?? ""} className={inputCls} />
      </Field>
      {sum ? (
        <Field label="Blok">
          <select name="blockId" defaultValue={blockId ?? blocks[0]?.id ?? ""} className={inputCls}>
            {blocks.map((b) => (
              <option key={b.id} value={b.id}>{b.label}</option>
            ))}
          </select>
        </Field>
      ) : (
        <Field label="Og'irlik, %" hint="B-blokdagi ulushi; jami 100%">
          <input name="weightPct" type="number" min={0.01} max={100} step={0.01} required defaultValue={c?.weight !== undefined ? Math.round(c.weight * 10000) / 100 : ""} className={inputCls} />
        </Field>
      )}
      <Field label="Baholovchi">
        <select name="evaluatorRole" defaultValue={c?.evaluatorRole ?? "commission"} className={inputCls}>
          {["commission", "commission_chair", "leadership", "prevention_inspector"].map((r) => (
            <option key={r} value={r}>{ROLE_LABEL[r]}</option>
          ))}
        </select>
      </Field>
      <Field label="Miqdor: 1 birlik uchun ball" hint="faqat «Miqdor × ball»">
        <input name="perUnit" type="number" min={0.5} step={0.5} defaultValue={(cfg.perUnit as number | undefined) ?? ""} className={inputCls} />
      </Field>
      <Field label="Miqdor: birlik nomi" hint="masalan: tadbir">
        <input name="unit" maxLength={60} defaultValue={(cfg.unit as { uz?: string } | undefined)?.uz ?? ""} className={inputCls} />
      </Field>
      <Field label="Metrika" hint="faqat «Avtomatik metrika»">
        <select name="metric" defaultValue={(cfg.metric as string | undefined) ?? ""} className={inputCls}>
          <option value="">—</option>
          {metrics.map((m) => (
            <option key={m.key} value={m.key}>{m.label}</option>
          ))}
        </select>
      </Field>
      <Field label="Metrika: to'liq ball chegarasi" hint="qiymat ≥ chegara → max ball (chiziqli)">
        <input name="threshold" type="number" min={0.01} step="any" defaultValue={(cfg.threshold as number | undefined) ?? ""} className={inputCls} />
      </Field>
    </>
  );
}

/** `/kpi/models/[id]?v=<versionId>` — model versiyasi: mezonlar, tekshiruv, nashr (KP P2 soddalashtirilgan). */
export default async function KpiModelPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  await requirePageUser("kpi.models.manage", "/kpi/models");
  const { id } = await params;
  const sp = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const vParam = typeof sp.v === "string" && UUID_RE.test(sp.v) ? sp.v : null;
  const d = await getVersionDetail(id, vParam);
  if (!d) notFound();
  const { model, version, def, issues } = d;
  const back = `/kpi/models/${id}?v=${version.id}`;
  const isDraft = version.status === "draft";
  const editableB = isDraft && model.part === "B";
  const metrics = editableB ? await listMetricOptions() : [];
  const criteria = def.blocks.flatMap((b) => b.criteria.map((c) => ({ c, b })));
  // D-123: ish beruvchi modeli — o'z bloklari, jami aniq 100 ball (og'irliksiz); eski B — og'irlikli.
  const employer = model.part === "B" && def.bScoring === "sum";
  const totalPts = Math.round(criteria.reduce((a, { c }) => a + c.max, 0) * 100) / 100;
  const blockOpts = def.blocks.map((b) => ({ id: d.blockIds[b.code], label: `${b.code}. ${b.name.uz}` }));
  const vstat = VSTATUS[version.status];

  const cols: Column<{ c: CriterionDef; b: (typeof def.blocks)[number] }>[] = [
    { id: "code", header: "Kod", width: 72, cell: ({ c }) => <span className="font-mono text-xs">{c.code}</span> },
    { id: "name", header: "Mezon", minWidth: 280, cell: ({ c, b }) => (<div className="flex flex-col"><span className="text-fg">{c.name.uz}</span><span className="text-2xs text-subtle">{b.code}. {b.name.uz}</span></div>) },
    { id: "max", header: "Max", align: "end", cell: ({ c }) => c.max },
    ...(model.part === "B" && !employer ? [{ id: "w", header: "Og'irlik", align: "end" as const, cell: ({ c }: { c: CriterionDef }) => (c.weight !== undefined ? `${Math.round(c.weight * 10000) / 100}%` : "—") }] : []),
    { id: "kind", header: "Hisoblash", cell: ({ c }) => (<div className="flex flex-col"><span>{KIND_LABEL[c.kind] ?? c.kind}</span><span className="text-2xs text-subtle">{ruleText(c)}</span></div>) },
    { id: "role", header: "Baholaydi", cell: ({ c }) => (c.kind === "survey" ? "Anonim (tizim)" : c.kind === "auto_metric" ? "Avtomatik (taklif)" : ROLE_LABEL[c.evaluatorRole ?? ""] ?? "—") },
    { id: "ev", header: "Dalil", cell: ({ c }) => (c.evidenceRequired ? "Majburiy" : <span className="text-subtle">Yo&apos;q</span>) },
  ];

  const versionCols: Column<ModelVersionRow>[] = [
    { id: "v", header: "Versiya", cell: (v) => <Link href={`/kpi/models/${id}?v=${v.id}`} className="font-medium text-fg hover:text-primary hover:underline">v{v.versionNo}</Link> },
    { id: "s", header: "Holat", cell: (v) => <Badge tone={VSTATUS[v.status].tone}>{VSTATUS[v.status].t}</Badge> },
    { id: "eff", header: "Kuchga kirish", cell: (v) => fmtDate(v.effectiveFrom) },
    { id: "doc", header: "Hujjat № / sana", cell: (v) => (v.approvalDocNumber ? `№ ${v.approvalDocNumber} · ${fmtDate(v.approvalDocDate)}` : "—") },
    { id: "pub", header: "Nashr qilgan", cell: (v) => (v.publishedAt ? `${v.publishedByName ?? "—"} · ${fmtDateTime(v.publishedAt)}` : "—") },
    { id: "hash", header: "Model hash", cell: (v) => (v.modelHash ? <span className="font-mono text-xs">{v.modelHash.slice(0, 8)}</span> : "—") },
    { id: "per", header: "Ishlatilgan davrlar", cell: (v) => (v.periods.length ? v.periods.map((p) => p.name).join(", ") : <span className="text-subtle">—</span>) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`${model.name} · v${version.versionNo}`}
        description={model.legalBasis ?? (model.part === "A" ? "Vazirlik nizomi (501-son buyruq)" : "Ish beruvchi mezonlari (ichki buyruq) — alohida 100 ballik shkala")}
        meta={
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={vstat.tone}>{vstat.t}</Badge>
            {model.isActive ? <Badge tone="success" icon="checkCircle">Faol model</Badge> : null}
            {!model.textVerified ? <Badge tone="warning" icon="alert">Matn tasdiqlanmagan</Badge> : null}
          </div>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/kpi/models" variant="ghost" iconLeft="chevronLeft">Modellar</ButtonLink>
            {!model.isActive && model.latestPublished ? (
              <form action={activateAction}>
                <input type="hidden" name="modelId" value={model.id} />
                <Back value={back} />
                <Button type="submit" variant="primary">Faol qilish</Button>
              </form>
            ) : null}
            {!model.draft ? (
              <form action={newVersionAction}>
                <input type="hidden" name="modelId" value={model.id} />
                <Back value={back} />
                <Button type="submit" variant="secondary" iconLeft="plus">Yangi versiya</Button>
              </form>
            ) : null}
          </div>
        }
      />
      <Flash sp={sp} />

      {version.status === "published" ? (
        <Alert tone="info" title={`Nashr qilingan ${fmtDate(version.approvalDocDate)} (№ ${version.approvalDocNumber})`}>
          Versiya o&apos;zgarmaydi. Tahrirlash uchun yangi versiya yarating — ochiq davrlar o&apos;z versiyasida qoladi.
          {version.approverName ? (
            <span className="mt-1 block">
              Tasdiqlagan: {version.approverPosition} {version.approverName}
              {version.approvalDocFileId ? (
                <>
                  {" · "}
                  <a className="text-link underline" href={`/api/v1/files/${version.approvalDocFileId}`} target="_blank" rel="noopener">
                    Buyruq fayli (PDF)
                  </a>
                </>
              ) : null}
            </span>
          ) : null}
        </Alert>
      ) : null}
      {model.part === "A" ? (
        <Alert tone="neutral" icon="lock" role="status">Normativ: bloklar, mezonlar, max ballar, toifalar va modifikatorlar vazirlik hujjatidan ({model.code === "otfiv501" ? "501-ilova2 §3–§12" : "VM 656"}) — tahrirlanmaydi. Ichki talqinlar [T] tasdiqlovchi hujjat raqami bilan nashr qilinadi.</Alert>
      ) : null}

      <Section
        title={`Mezonlar (${criteria.length})`}
        description={
          model.part === "A"
            ? `Jami ${def.totalMax} ball: ${def.blocks.map((b) => `${b.code} — ${b.max}`).join(" · ")}`
            : employer
              ? `Ish beruvchi: alohida 100 ballik shkala, ball = Σ mezon ballari. ${def.blocks.map((b) => `${b.code} — ${b.max}`).join(" · ")}. Toifa va ustamaga ta'sir qilmaydi.`
              : "B-blok: s = ball / max; B = 100 · Σ(w·s) / Σw. B toifa va ustamaga ta'sir qilmaydi."
        }
        id="crit"
      >
        {employer ? (
          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-muted">Mezonlar jami</span>
              <span className={totalPts === 100 ? "font-semibold text-success-fg" : "font-semibold text-danger-fg"}>{totalPts} / 100 ball</span>
            </div>
            <Progress value={Math.min(totalPts, 100)} max={100} tone={totalPts === 100 ? "success" : "warning"} aria-label="Mezonlar jami ball" />
          </div>
        ) : null}
        {model.part === "B" && !employer && d.bWeightPct !== null ? (
          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-muted">Og&apos;irliklar jami</span>
              <span className={d.bWeightPct === 100 ? "font-semibold text-success-fg" : "font-semibold text-danger-fg"}>{d.bWeightPct}% / 100%</span>
            </div>
            <Progress value={Math.min(d.bWeightPct, 100)} max={100} tone={d.bWeightPct === 100 ? "success" : "warning"} aria-label="Og'irliklar jami" />
          </div>
        ) : null}
        <Table
          caption="Mezonlar"
          columns={cols}
          rows={criteria}
          getRowId={({ c }) => c.code}
          density="compact"
          empty={<EmptyState compact icon="listChecks" title="Hali mezon yo'q" description={editableB ? "Quyidagi formadan B-blok mezonini qo'shing." : "Bu versiyada mezon yo'q."} />}
        />
        {model.part === "A" && def.scales.length ? (
          <div className="grid gap-3 text-xs sm:grid-cols-2">
            <div>
              <p className="mb-1 font-semibold text-fg">Toifalar (A ≥ chegara)</p>
              <ul className="flex flex-col gap-0.5 text-muted">
                {def.scales.map((s) => (
                  <li key={s.code}>{s.name.uz}: A ≥ {s.minScore}{s.bonusCapPct !== null ? ` · ustama ≤ ${s.bonusCapPct}%` : " · ustama — ichki qaror"}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-1 font-semibold text-fg">Modifikatorlar (tartib bo&apos;yicha) va chegaraviy talablar</p>
              <ul className="flex flex-col gap-0.5 text-muted">
                {def.modifiers.map((m) => (
                  <li key={m.code}>{m.orderNo}. {m.code} — {m.kind === "mul" ? `×${m.value}` : m.kind === "add" ? `+${m.value}` : "chegara 100"}</li>
                ))}
                {def.thresholds.map((t) => (
                  <li key={t.code}>Chegaraviy: {t.code} ({t.op} {String(t.value)})</li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}
      </Section>

      {editableB && employer ? (
        <Section title={`Bloklar (${def.blocks.length})`} description="Ish beruvchi mezonlari bloklari. Blok bali — mezonlari yig'indisi (avtomatik)." id="blocks">
          <div className="flex flex-col gap-2">
            {def.blocks.map((b) => (
              <details key={b.code} className="rounded-md border border-line-subtle p-3">
                <summary className="cursor-pointer text-sm text-fg">
                  <span className="font-mono text-xs">{b.code}</span> · {b.name.uz} · {b.max} ball · {b.criteria.length} mezon
                </summary>
                <form action={updateBlockAction} className="mt-3 grid gap-3 sm:grid-cols-[8rem_1fr_auto]">
                  <input type="hidden" name="versionId" value={version.id} />
                  <input type="hidden" name="blockId" value={d.blockIds[b.code]} />
                  <Back value={back} />
                  <Field label="Kod">
                    <input name="code" required maxLength={8} defaultValue={b.code} className={inputCls} />
                  </Field>
                  <Field label="Blok nomi">
                    <input name="name" required maxLength={200} defaultValue={b.name.uz} className={inputCls} />
                  </Field>
                  <div className="flex items-end">
                    <Button type="submit" size="sm" variant="primary">Saqlash</Button>
                  </div>
                </form>
                {def.blocks.length > 1 ? (
                  <form action={deleteBlockAction} className="mt-2">
                    <input type="hidden" name="versionId" value={version.id} />
                    <input type="hidden" name="blockId" value={d.blockIds[b.code]} />
                    <Back value={back} />
                    <ConfirmButton confirm={`'${b.code}. ${b.name.uz}' bloki o'chirilsinmi? (Faqat bo'sh blok o'chadi.)`} variant="danger-ghost" size="sm" iconLeft="trash">O&apos;chirish</ConfirmButton>
                  </form>
                ) : null}
              </details>
            ))}
            <form action={addBlockAction} className="grid gap-3 rounded-md border border-dashed border-line p-3 sm:grid-cols-[8rem_1fr_auto]">
              <input type="hidden" name="versionId" value={version.id} />
              <Back value={back} />
              <Field label="Kod" hint="masalan: 2">
                <input name="code" required maxLength={8} className={inputCls} />
              </Field>
              <Field label="Yangi blok nomi">
                <input name="name" required maxLength={200} className={inputCls} />
              </Field>
              <div className="flex items-end">
                <Button type="submit" size="sm" variant="secondary" iconLeft="plus">Blok qo&apos;shish</Button>
              </div>
            </form>
          </div>
        </Section>
      ) : null}

      {editableB ? (
        <>
          <Section title="Mezon qo'shish" id="crit-add">
            <form action={addCriterionAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <input type="hidden" name="versionId" value={version.id} />
              <Back value={back} />
              <CriterionFields metrics={metrics} blocks={blockOpts} sum={employer} />
              <div className="sm:col-span-2 lg:col-span-4">
                <Button type="submit" variant="primary" iconLeft="plus">Qo&apos;shish</Button>
              </div>
            </form>
          </Section>
          {criteria.length ? (
            <Section title="Mezonlarni tahrirlash" id="crit-edit">
              <div className="flex flex-col gap-2">
                {criteria.map(({ c, b }) => (
                  <details key={c.code} className="rounded-md border border-line-subtle p-3">
                    <summary className="cursor-pointer text-sm text-fg">
                      <span className="font-mono text-xs">{c.code}</span> · {c.name.uz} · {c.max} ball{!employer && c.weight !== undefined ? ` · ${Math.round(c.weight * 10000) / 100}%` : ""}
                    </summary>
                    <form action={updateCriterionAction} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <input type="hidden" name="versionId" value={version.id} />
                      <input type="hidden" name="criterionId" value={d.criteriaIds[c.code]} />
                      <Back value={back} />
                      <CriterionFields c={c} metrics={metrics} blocks={blockOpts} blockId={d.blockIds[b.code]} sum={employer} />
                      <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
                        <Button type="submit" variant="primary" size="sm">Saqlash</Button>
                      </div>
                    </form>
                    <form action={deleteCriterionAction} className="mt-2">
                      <input type="hidden" name="versionId" value={version.id} />
                      <input type="hidden" name="criterionId" value={d.criteriaIds[c.code]} />
                      <Back value={back} />
                      <ConfirmButton confirm={`'${c.code} ${c.name.uz}' mezoni o'chirilsinmi? Qoralamadan olib tashlanadi.`} variant="danger-ghost" size="sm" iconLeft="trash">O&apos;chirish</ConfirmButton>
                    </form>
                  </details>
                ))}
              </div>
            </Section>
          ) : null}
        </>
      ) : null}

      {isDraft ? (
        <Section title="Tekshiruv va nashr" description="Nashrdan keyin versiya o'zgarmaydi va keyingi ochiladigan davrlarda ishlatiladi." id="publish">
          {issues.length ? (
            <Alert tone="danger" title={`✗ ${issues.length} ta xato — nashr qilib bo'lmaydi`}>
              <ul className="list-disc pl-4">
                {issues.slice(0, 12).map((i, k) => (
                  <li key={k}>{i.message}</li>
                ))}
              </ul>
            </Alert>
          ) : (
            <Alert tone="success" role="status">✓ Nashrga tayyor</Alert>
          )}
          {model.part === "B" ? (
            <EmployerPublishForm versionId={version.id} versionNo={version.versionNo} back={back} maxDate={todayTashkent()} disabled={issues.length > 0} />
          ) : (
            <form action={publishAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <input type="hidden" name="versionId" value={version.id} />
              <Back value={back} />
              <Field label="Tasdiqlovchi hujjat №" hint="ichki tartib-qoida / buyruq raqami">
                <input name="docNumber" required maxLength={40} className={inputCls} />
              </Field>
              <Field label="Hujjat sanasi">
                <input name="docDate" type="date" required max={todayTashkent()} className={inputCls} />
              </Field>
              <Field label="Kuchga kirish sanasi" hint="bo'sh — hujjat sanasi">
                <input name="effectiveFrom" type="date" className={inputCls} />
              </Field>
              <div className="flex items-end">
                <ConfirmButton confirm={`v${version.versionNo} nashr qilinsinmi? Nashrdan keyin versiya o'zgarmaydi.`} variant="primary" disabled={issues.length > 0}>Nashr qilish</ConfirmButton>
              </div>
            </form>
          )}
          <form action={deleteDraftAction}>
            <input type="hidden" name="versionId" value={version.id} />
            <input type="hidden" name="modelId" value={model.id} />
            <Back value={back} />
            <ConfirmButton confirm="Qoralama o'chirilsinmi? (Model boshqa versiyasiz bo'lsa, model ham o'chadi.)" variant="danger-ghost" size="sm" iconLeft="trash">Qoralamani o&apos;chirish</ConfirmButton>
          </form>
        </Section>
      ) : null}

      <Section title="Versiyalar" id="versions">
        <Table caption="Model versiyalari" columns={versionCols} rows={model.versions} getRowId={(v) => v.id} activeRowId={version.id} density="compact" />
      </Section>
    </div>
  );
}
