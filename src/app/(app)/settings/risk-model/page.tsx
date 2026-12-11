import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { canManageRisk, getRiskModel, lastRiskRun, riskDistribution, RISK_FACTORS, RISK_FACTOR_LABEL, RISK_MODEL_DEFAULTS } from "@/server/risk";
import { livingFormOptions } from "@/server/living";
import { Alert, Button, Card, cn, controlClasses, formatDateTime, formatNumber, PageHeader } from "@/components/ui";
import { recomputeRiskAction, saveRiskModelAction } from "./actions";

export const metadata: Metadata = { title: "Xavf modeli" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) || undefined;
const field = cn(controlClasses, "h-9 w-full min-w-0 px-2.5 text-sm text-fg");

const RANGES = [
  { key: "attendanceHours", label: "Davomat: sababsiz soat (oxirgi 30 kun)", step: "1", unit: "soat" },
  { key: "debtSubjects", label: "Qarzdor fanlar soni", step: "1", unit: "fan" },
  { key: "gpaDrop", label: "GPA pasayishi (oldingi yil − oxirgi yil)", step: "0.05", unit: "ball" },
  { key: "contractUnpaidPct", label: "Kontraktning to'lanmagan qismi", step: "1", unit: "%" },
] as const;

function Num({ name, label, value, step = "1", min = 0, max }: { name: string; label: string; value: number; step?: string; min?: number; max?: number }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
      {label}
      <input type="number" name={name} defaultValue={value} step={step} min={min} max={max} required className={field} />
    </label>
  );
}

/**
 * `/settings/risk-model` (D-125) — erta ogohlantirish: omillar og'irligi, chegaralar, zonalar, avtomatik zona (standart o'chiq)
 * va qizilga o'tganda bildirishnoma. Ruxsat — `settings.manage` (aks holda 404). Hisob — tungi sinxrondan keyin (DB-only).
 */
export default async function RiskModelPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/settings/risk-model");
  if (!canManageRisk(ctx)) notFound();
  const sp = await searchParams;
  const [m, last, dist, opts] = await Promise.all([getRiskModel(), lastRiskRun(), riskDistribution(), livingFormOptions()]);
  const wsum = RISK_FACTORS.reduce((a, k) => a + m.weights[k], 0) || 1;
  const n = (lvl: string) => dist.find((d) => d.level === lvl)?.n ?? 0;
  const msg = one(sp, "msg");
  const err = one(sp, "err");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Xavf modeli"
        description="Talaba xavf balli (0–100): davomat, qarzdor fanlar, GPA pasayishi, kontrakt qarzi, ijarada yashash va tashrif normasi. Har kuni tungi sinxrondan keyin faqat lokal ma'lumotdan hisoblanadi (HEMIS'ga so'rov yo'q). Har o'zgarish audit jurnaliga yoziladi."
      />
      {msg ? <Alert tone="success">{msg}</Alert> : null}
      {err ? <Alert tone="danger" title="Saqlanmadi">{err}</Alert> : null}

      <Card title="Oxirgi hisob" subtitle={last ? `${formatDateTime(last.at)} · ${last.trigger === "nightly" ? "tungi sinxrondan keyin" : "qo'lda"} · ${Math.round(last.durationMs / 100) / 10} s` : "Hali hisoblanmagan — tungi sinxrondan keyin avtomatik hisoblanadi yoki hozir ishga tushiring."}>
        <div className="flex flex-col gap-3">
          <p className="m-0 text-sm text-fg" data-testid="risk-dist">
            Qizil: <b className="te-num">{formatNumber(n("high"))}</b> · Sariq: <b className="te-num">{formatNumber(n("medium"))}</b> · Yashil: <b className="te-num">{formatNumber(n("stable"))}</b>
            {last ? ` · kritik: ${formatNumber(last.critical)} · qizilga o'tgan: ${formatNumber(last.newlyRed)} (bildirishnoma: ${formatNumber(last.notified)} tyutor)` : ""}
          </p>
          <form action={recomputeRiskAction}>
            <Button type="submit" size="sm" variant="secondary" iconLeft="refresh">
              Hozir qayta hisoblash
            </Button>
          </form>
        </div>
      </Card>

      <form action={saveRiskModelAction} className="flex flex-col gap-6" data-testid="risk-model-form">
        <Card title="Omillar og'irligi" subtitle="Ball = Σ og'irlik × omil ulushi / Σ og'irlik × 100. 0 — omil hisobga olinmaydi.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {RISK_FACTORS.map((k) => (
              <Num key={k} name={`w.${k}`} label={`${RISK_FACTOR_LABEL[k]} · hozir ${Math.round((m.weights[k] / wsum) * 100)}%`} value={m.weights[k]} max={100} />
            ))}
          </div>
        </Card>

        <Card title="Chegaralar" subtitle="Quyi chegaragacha — omil 0, yuqori chegaradan — to'liq (1), oralig'ida chiziqli.">
          <div className="grid gap-4 lg:grid-cols-2">
            {RANGES.map((r) => (
              <fieldset key={r.key} className="m-0 grid grid-cols-2 gap-3 rounded-control border border-line p-3">
                <legend className="px-1 text-xs text-muted">{r.label}</legend>
                <Num name={`${r.key}.low`} label={`Quyi (${r.unit})`} value={m.thresholds[r.key].low} step={r.step} />
                <Num name={`${r.key}.high`} label={`Yuqori (${r.unit})`} value={m.thresholds[r.key].high} step={r.step} />
              </fieldset>
            ))}
            <fieldset className="m-0 flex flex-col gap-1 rounded-control border border-line p-3">
              <legend className="px-1 text-xs text-muted">&quot;Ijarada yashash&quot; deb hisoblanadigan turlar (ERP qiymati HEMIS&apos;dan ustun)</legend>
              {opts.accommodation.map((o) => (
                <label key={o.code} className="inline-flex items-center gap-2 text-sm text-fg">
                  <input type="checkbox" name="rentCodes" value={o.code} defaultChecked={m.rentCodes.includes(o.code)} />
                  {o.name}
                </label>
              ))}
            </fieldset>
          </div>
          <p className="mt-3 text-xs text-muted">
            Davomat: har tun joriy semestr sababsiz soatlari saqlanadi va 30 kunlik farq olinadi; tarix hali 30 kun bo&apos;lmasa — mavjud kunlar farqi 30 kunga keltiriladi, umuman bo&apos;lmasa — semestr o&apos;rtachasi (taxmin, kartada ochiq yoziladi). Tashrif normasi: joriy chorakda rad etilgan tashrif (norma bajarilmagan bo&apos;lsa) — to&apos;liq; aks holda chorakning o&apos;tgan qismiga nisbatan kechikish.
          </p>
        </Card>

        <Card title="Zonalar va amallar">
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Num name="zones.yellow" label="Sariq zona: ball ≥" value={m.zones.yellow} min={1} max={99} />
              <Num name="zones.red" label="Qizil zona: ball ≥" value={m.zones.red} min={2} max={100} />
              <Num name="zones.critical" label="Kritik belgisi: ball ≥" value={m.zones.critical} min={2} max={100} />
            </div>
            <label className="flex items-start gap-2 text-sm text-fg">
              <input type="checkbox" name="notifyRed" defaultChecked={m.notifyRed} className="mt-1" />
              <span>
                Talaba qizil zonaga o&apos;tganda tyutorga bildirishnoma
                <span className="block text-xs text-muted">Ilova ichida va Telegram (tyutor bog&apos;lagan bo&apos;lsa). Tyutor bo&apos;yicha kuniga bitta xabar; birinchi hisobda yuborilmaydi.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm text-fg">
              <input type="checkbox" name="autoZone" defaultChecked={m.autoZone} className="mt-1" data-testid="risk-autozone" />
              <span>
                Avtomatik zona (tashrif normasi uchun yashil/sariq/qizil hudud)
                <span className="block text-xs text-muted">
                  Yoqilsa, qo&apos;lda hudud belgilanmagan talabalarga xavf zonasidan hudud o&apos;rnatiladi (D-120 normalari shu bilan ishlaydi). Qo&apos;lda belgilash doim ustun. O&apos;chirilsa avtomatik belgilar olib tashlanadi. Standart: o&apos;chiq.
                </span>
              </span>
            </label>
          </div>
        </Card>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" iconLeft="check">
            Saqlash
          </Button>
          <span className="text-xs text-muted">
            Standart: og&apos;irliklar {RISK_FACTORS.map((k) => RISK_MODEL_DEFAULTS.weights[k]).join("/")}, sariq ≥ {RISK_MODEL_DEFAULTS.zones.yellow}, qizil ≥ {RISK_MODEL_DEFAULTS.zones.red}.
          </span>
        </div>
      </form>
    </div>
  );
}
