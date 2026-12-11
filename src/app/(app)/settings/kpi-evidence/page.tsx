import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { canManageEvidenceSettings, getEvidenceSettingsView, type EvidenceCriterionRow } from "@/server/kpi";
import { DEFAULT_MAX_ENTRIES, EVIDENCE_BOUNDS, formatMb } from "@/server/kpi/evidence-rules";
import { Alert, Badge, Button, Card, cn, controlClasses, PageHeader, Table, type Column } from "@/components/ui";
import { KIND_LABEL } from "@/components/kpi/pages/common";
import { saveEvidenceSettingsAction } from "./actions";

export const metadata: Metadata = { title: "KPI dalil qoidalari" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) || undefined;
const field = cn(controlClasses, "h-9 w-full min-w-0 px-2.5 text-sm text-fg");

const SOURCE: Record<EvidenceCriterionRow["source"], string> = {
  criterion: "Mezon sozlamasi",
  model: "Model (nashr)",
  general: "Umumiy sozlama",
  default: "Standart",
};

/**
 * `/settings/kpi-evidence` (D-131) — dalil yozuvlari va fayl chegaralari: umumiy yozuvlar soni, yozuvga fayllar soni, fayl hajmi
 * (≤ 2 MB) va har mezon bo'yicha yozuvlar soni (`app_settings['kpi.evidence'].perCriterion`; nashr qilingan model o'zgarmaydi).
 * Ruxsat — `kpi.models.manage` yoki `settings.manage` (aks holda 404).
 */
export default async function KpiEvidenceSettingsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/settings/kpi-evidence");
  if (!canManageEvidenceSettings(ctx)) notFound();
  const sp = await searchParams;
  const { settings, models, blocks } = await getEvidenceSettingsView(ctx);
  const msg = one(sp, "msg");
  const err = one(sp, "err");
  const B = EVIDENCE_BOUNDS;

  const cols: Column<EvidenceCriterionRow>[] = [
    {
      id: "name",
      header: "Mezon",
      minWidth: 220,
      cell: (c) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-fg" title={c.name}>
            <span className="te-num text-muted">{c.code}.</span> {c.name}
          </span>
          <span className="text-2xs text-subtle">{KIND_LABEL[c.kind] ?? c.kind}</span>
        </span>
      ),
    },
    {
      id: "effective",
      header: "Amaldagi",
      align: "end",
      cell: (c) => (
        <span className="flex flex-col items-end">
          <span className="te-num font-semibold text-fg">{c.effective}</span>
          <span className="text-2xs text-subtle">{SOURCE[c.source]}</span>
        </span>
      ),
    },
    { id: "model", header: "Modelda", align: "end", cell: (c) => (c.modelValue !== null ? <span className="te-num">{c.modelValue}</span> : <span className="text-subtle">—</span>) },
    {
      id: "min",
      header: "Minimum",
      align: "end",
      cell: (c) =>
        c.min !== null ? (
          <span className="te-num" title="quantity_capped: ⌈chegara / birlik bali⌉ — barcha birliklarni isbotlash uchun">
            {c.min}
          </span>
        ) : (
          <span className="text-subtle">—</span>
        ),
    },
    {
      id: "override",
      header: "Mezon bo'yicha",
      width: 120,
      cell: (c) => (
        <input
          type="number"
          name={`pc:${c.code}`}
          min={B.maxEntries.min}
          max={B.maxEntries.max}
          step={1}
          inputMode="numeric"
          defaultValue={c.override ?? ""}
          placeholder="—"
          aria-label={`${c.code} mezoni yozuvlari soni`}
          className={cn(field, "w-24")}
        />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="KPI dalil qoidalari"
        description="Tyutor dalilidagi yozuvlar soni va fayl chegaralari. Kamaytirilsa — mavjud yozuv va fayllar saqlanadi, faqat yangisini qo'shish bloklanadi. Har o'zgarish audit jurnaliga yoziladi."
      />
      {msg ? <Alert tone="success">{msg}</Alert> : null}
      {err ? <Alert tone="danger" title="Saqlanmadi">{err}</Alert> : null}

      <form action={saveEvidenceSettingsAction} className="flex flex-col gap-6">
        <Card title="Umumiy chegaralar" subtitle="Server va tyutor formasi shu qiymatlardan foydalanadi.">
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
              Standart yozuvlar soni
              <input
                type="number"
                name="maxEntries"
                min={B.maxEntries.min}
                max={B.maxEntries.max}
                step={1}
                inputMode="numeric"
                defaultValue={settings.maxEntries ?? ""}
                placeholder={String(DEFAULT_MAX_ENTRIES)}
                className={field}
              />
              <span>
                {B.maxEntries.min}–{B.maxEntries.max}; bo&apos;sh — {DEFAULT_MAX_ENTRIES}. Mezon yoki model qiymati bo&apos;lsa — o&apos;sha ustun.
              </span>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
              Yozuvga fayllar soni
              <input type="number" name="filesPerEntry" min={B.filesPerEntry.min} max={B.filesPerEntry.max} step={1} inputMode="numeric" required defaultValue={settings.filesPerEntry} className={field} />
              <span>
                {B.filesPerEntry.min}–{B.filesPerEntry.max}; standart {B.filesPerEntry.def}.
              </span>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
              Fayl hajmi, MB
              <input type="number" name="maxFileMb" min={B.maxFileMb.min} max={B.maxFileMb.max} step={B.maxFileMb.step} inputMode="decimal" required defaultValue={settings.maxFileMb} className={field} />
              <span>
                {formatMb(B.maxFileMb.min)}–{formatMb(B.maxFileMb.max)} MB; standart {formatMb(B.maxFileMb.def)} MB (oshirib bo&apos;lmaydi). E&apos;tiroz fayllariga ham amal qiladi.
              </span>
            </label>
          </div>
        </Card>

        <Card
          title="Mezon bo'yicha yozuvlar soni"
          subtitle="Tartib: mezon sozlamasi → model qiymati → umumiy → 10. “Miqdor” mezonlarida kamida minimum (⌈chegara / birlik bali⌉). Bo'sh — mezon sozlamasi yo'q."
          padding="none"
        >
          {models.length ? (
            <div className="flex flex-col">
              <p className="m-0 flex min-w-0 flex-wrap items-center gap-2 px-4 pt-3 text-xs text-muted">
                Faol modellar:
                {models.map((m) => (
                  <Badge key={m.part} tone="neutral" className="max-w-full">
                    {`${m.part === "B" ? "Ish beruvchi" : "Nizom"} · ${m.label}`}
                  </Badge>
                ))}
              </p>
              {blocks.map((b) => (
                <section key={`${b.part}-${b.code}`} className="flex flex-col gap-2 pt-4">
                  <h3 className="m-0 truncate px-4 text-sm font-semibold text-fg" title={b.name}>
                    {b.part === "B" ? "Ish beruvchi" : "Nizom"} · {b.code}. {b.name}
                  </h3>
                  <Table columns={cols} rows={b.criteria} getRowId={(c) => c.code} caption={`${b.code} bloki mezonlari yozuvlar chegarasi`} density="compact" />
                </section>
              ))}
            </div>
          ) : (
            <div className="p-4">
              <Alert tone="info">
                Faol nashr qilingan KPI modeli yo&apos;q. <Link className="text-link underline" href="/kpi/models">KPI → Modellar</Link>
              </Alert>
            </div>
          )}
        </Card>

        <div>
          <Button type="submit" variant="primary" iconLeft="check">
            Saqlash
          </Button>
        </div>
      </form>
    </div>
  );
}
