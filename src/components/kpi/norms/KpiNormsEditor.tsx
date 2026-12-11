"use client";

import { useMemo, useState } from "react";
import { Badge, Button, cn, controlClasses, Icon } from "@/components/ui";

/*
 * D-123: KPI bajarish normalari muharriri (Sozlamalar → KPI bajarish normalari). Blok → mezon → (kichik mezonlar) kartasi;
 * har mezon uchun HAR CHORAK alohida katak: kerakli ko'rsatkich (son/%), birlik, ball qoidasi, pog'onalar, birlik × ball, chegara,
 * tavsiya ball (faqat komissiya bahosi). Maksimal ball — qulf (nizom bo'yicha o'zgarmaydi). Yopilgan/arxiv chorak — faqat o'qish.
 * Saqlash — faqat o'zgargan kataklar (JSON) Server Action'ga; tekshiruv serverda (`parseNorm`).
 */

export type EditorRule = "proportional" | "steps" | "boolean" | "per_unit";
export type EditorNorm = {
  target: number | null;
  unit: "count" | "pct";
  unitLabel?: string;
  rule: EditorRule;
  steps?: { min: number; points: number }[];
  perUnit?: number;
  cap?: number;
  suggest?: boolean;
  note?: string;
};
export type EditorQuarter = { id: string; no: number; name: string; status: string; locked: boolean };
export type EditorCriterion = {
  code: string;
  name: string;
  description: string | null;
  kind: string;
  max: number;
  supported: boolean;
  rules: EditorRule[];
  modelRule: string;
  levels: { score: number; label: string }[];
  unitLabel: string | null;
  defaultUnit: "count" | "pct";
};
export type EditorBlock = { code: string; name: string; max: number; criteria: EditorCriterion[] };

const RULE_SHORT: Record<EditorRule, string> = {
  proportional: "Proporsional",
  steps: "Pog'onali",
  boolean: "Ha / yo'q",
  per_unit: "Birlik × ball",
};
const KIND_LABEL: Record<string, string> = {
  manual_scale: "Komissiya bahosi",
  quantity_capped: "Miqdor (birlik × ball)",
  auto_metric: "Avtomatik ko'rsatkich",
  boolean: "Ha / yo'q",
  range: "Oraliqlar",
  survey: "So'rovnoma",
  competitive: "Raqobat",
};

type Cell = { on: boolean; target: string; unit: "count" | "pct"; unitLabel: string; rule: EditorRule; steps: string; perUnit: string; cap: string; suggest: boolean; note: string };

const s = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

function toCell(n: EditorNorm | undefined, c: EditorCriterion): Cell {
  if (!n) return { on: false, target: "", unit: c.defaultUnit, unitLabel: c.unitLabel ?? "", rule: c.rules[0] ?? "proportional", steps: "", perUnit: "", cap: s(c.max), suggest: c.kind === "manual_scale", note: "" };
  return {
    on: true,
    target: s(n.target),
    unit: n.unit,
    unitLabel: n.unitLabel ?? "",
    rule: n.rule,
    steps: (n.steps ?? []).map((x) => `${x.min}:${x.points}`).join(", "),
    perUnit: s(n.perUnit),
    cap: s(n.cap),
    suggest: !!n.suggest,
    note: n.note ?? "",
  };
}

const num = (v: string): number | undefined => {
  const t = v.trim().replace(",", ".");
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : Number.NaN;
};

/** Katak → norma (server qayta tekshiradi). `null` — norma yo'q (model qoidasi). */
function toNorm(c: Cell, kind: string): EditorNorm | null {
  if (!c.on) return null;
  const n: EditorNorm = { target: num(c.target) ?? null, unit: c.unit, rule: c.rule };
  if (c.unitLabel.trim()) n.unitLabel = c.unitLabel.trim();
  if (c.rule === "steps")
    n.steps = c.steps
      .split(/[;,\n]+/)
      .map((x) => x.trim())
      .filter(Boolean)
      .map((x) => {
        const [a, b] = x.split(/[:=→]/).map((y) => num(y ?? "") ?? Number.NaN);
        return { min: a, points: b };
      });
  if (c.rule === "per_unit") {
    n.perUnit = num(c.perUnit);
    n.cap = num(c.cap);
  }
  if (kind === "manual_scale" && c.suggest) n.suggest = true;
  if (c.note.trim()) n.note = c.note.trim();
  return n;
}

const same = (a: EditorNorm | null, b: EditorNorm | null) => JSON.stringify(a) === JSON.stringify(b);
const field = cn(controlClasses, "h-8 w-full min-w-0 px-2 text-sm");

export function KpiNormsEditor({
  action,
  part,
  year,
  quarters,
  blocks,
  initial,
  available,
}: {
  action: (form: FormData) => Promise<void>;
  part: "A" | "B";
  year: string;
  quarters: EditorQuarter[];
  blocks: EditorBlock[];
  initial: Record<string, Record<string, EditorNorm>>;
  available: Record<string, string[] | null>;
}) {
  const crits = useMemo(() => blocks.flatMap((b) => b.criteria), [blocks]);
  const start = useMemo(() => {
    const m: Record<string, Cell> = {};
    for (const c of crits) for (const q of quarters) m[`${c.code}|${q.id}`] = toCell(initial[q.id]?.[c.code], c);
    return m;
  }, [crits, quarters, initial]);
  const [cells, setCells] = useState(start);
  const [pending, setPending] = useState(false);
  const open = quarters.filter((q) => !q.locked);
  const set = (k: string, patch: Partial<Cell>) => setCells((cur) => ({ ...cur, [k]: { ...cur[k], ...patch } }));
  const has = (q: string, code: string) => available[q] === null || available[q] === undefined || available[q]!.includes(code);

  const copyRow = (code: string) => {
    const src = open.find((q) => has(q.id, code));
    if (!src) return;
    const v = cells[`${code}|${src.id}`];
    setCells((cur) => {
      const next = { ...cur };
      for (const q of open) if (has(q.id, code)) next[`${code}|${q.id}`] = { ...v };
      return next;
    });
  };

  const changes = useMemo(() => {
    const out: { periodId: string; code: string; norm: EditorNorm | null }[] = [];
    for (const c of crits)
      for (const q of open) {
        if (!c.supported || !has(q.id, c.code)) continue;
        const k = `${c.code}|${q.id}`;
        const now = toNorm(cells[k], c.kind);
        const was = initial[q.id]?.[c.code] ?? null;
        if (!same(now, was ? toNorm(toCell(was, c), c.kind) : null)) out.push({ periodId: q.id, code: c.code, norm: now });
      }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cells, crits, open, initial]);

  if (!quarters.length) return <p className="m-0 text-sm text-muted">Bu o&apos;quv yilida chorak davrlari yo&apos;q — avval KPI → Davrlar bo&apos;limida choraklarni yarating.</p>;

  return (
    <form
      action={async (f) => {
        setPending(true);
        try {
          await action(f);
        } finally {
          setPending(false);
        }
      }}
      className="flex flex-col gap-4"
      data-testid="kpi-norms-editor"
    >
      <input type="hidden" name="part" value={part} />
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="changes" value={JSON.stringify(changes)} />
      <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 rounded-card border border-line bg-surface/95 p-2 backdrop-blur">
        <Button type="submit" variant="primary" iconLeft="check" loading={pending} disabled={pending || !changes.length}>
          Normalarni saqlash
        </Button>
        <span className="text-xs text-muted" aria-live="polite">
          {changes.length ? `${changes.length} ta katak o'zgargan` : "O'zgarish yo'q"}
        </span>
      </div>
      {blocks.map((b) => (
        <section key={b.code} className="flex flex-col gap-3" aria-labelledby={`blk-${b.code}`}>
          <h3 id={`blk-${b.code}`} className="m-0 flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
            {b.code}. {b.name}
            <span className="inline-flex items-center gap-1 text-xs font-normal text-muted" title="Nizom bo'yicha qat'iy — o'zgarmaydi">
              <Icon name="lock" size={12} /> {b.max} ball
            </span>
          </h3>
          {b.criteria.map((c) => (
            <article key={c.code} className="rounded-card border border-line p-3" data-testid={`norm-crit-${c.code}`}>
              <header className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-sm font-medium text-fg">
                    <span className="te-num text-muted">{c.code}</span> {c.name}
                  </p>
                  <p className="m-0 mt-0.5 text-xs text-muted">
                    {KIND_LABEL[c.kind] ?? c.kind} · Model qoidasi: {c.modelRule}
                  </p>
                  {c.levels.length ? (
                    <details className="mt-1">
                      <summary className="cursor-pointer text-xs text-link">Kichik mezonlar / darajalar ({c.levels.length})</summary>
                      <ul className="m-0 mt-1 list-disc pl-5 text-xs text-muted">
                        {c.levels.map((l) => (
                          <li key={`${l.score}-${l.label}`}>
                            <span className="te-num">{l.score}</span> — {l.label}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
                <Badge tone="neutral" size="sm">
                  <span className="inline-flex items-center gap-1" title="Maksimal ball nizom bo'yicha qat'iy — o'zgarmaydi">
                    <Icon name="lock" size={12} /> maks. {c.max}
                  </span>
                </Badge>
                {c.supported && open.length > 1 ? (
                  <button type="button" className="whitespace-nowrap text-xs text-link hover:underline disabled:opacity-50" disabled={pending} onClick={() => copyRow(c.code)}>
                    Barcha choraklarga nusxalash
                  </button>
                ) : null}
              </header>
              {!c.supported ? (
                <p className="m-0 mt-2 text-xs text-subtle">Bu mezon turiga norma qo&apos;llanmaydi — model qoidasi amal qiladi.</p>
              ) : (
                <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  {quarters.map((q) => {
                    const k = `${c.code}|${q.id}`;
                    const v = cells[k];
                    const dis = q.locked || pending;
                    const label = `${c.code}, ${q.no}-chorak`;
                    if (!has(q.id, c.code))
                      return (
                        <div key={q.id} className="rounded-control border border-dashed border-line p-2 text-xs text-subtle">
                          {q.no}-chorak: mezon bu chorak modelida yo&apos;q
                        </div>
                      );
                    return (
                      <fieldset key={q.id} className={cn("m-0 flex min-w-0 flex-col gap-1.5 rounded-control border p-2", v.on ? "border-primary bg-primary-soft" : "border-line")} disabled={dis}>
                        <legend className="px-1 text-xs text-muted">
                          <span className="font-medium text-fg">{q.no}-chorak</span> · {q.locked ? "yopilgan — o'zgarmaydi" : q.status === "draft" ? "qoralama" : "ochiq"}
                        </legend>
                        <label className="inline-flex items-center gap-2 text-xs text-fg">
                          <input type="checkbox" checked={v.on} onChange={(e) => set(k, { on: e.target.checked })} aria-label={`${label}: norma o'rnatish`} />
                          Norma o&apos;rnatilgan
                        </label>
                        {v.on ? (
                          <>
                            <label className="flex flex-col gap-0.5 text-2xs text-muted">
                              Ball qoidasi
                              <select className={field} value={v.rule} onChange={(e) => set(k, { rule: e.target.value as EditorRule })} aria-label={`${label}: ball qoidasi`}>
                                {c.rules.map((r) => (
                                  <option key={r} value={r}>
                                    {RULE_SHORT[r]}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <div className="grid grid-cols-[1fr_auto] gap-1">
                              <label className="flex min-w-0 flex-col gap-0.5 text-2xs text-muted">
                                Kerakli ko&apos;rsatkich{v.rule === "per_unit" ? " (ixtiyoriy)" : ""}
                                <input className={field} inputMode="decimal" value={v.target} onChange={(e) => set(k, { target: e.target.value })} aria-label={`${label}: kerakli ko'rsatkich`} />
                              </label>
                              <label className="flex flex-col gap-0.5 text-2xs text-muted">
                                Tur
                                <select className={cn(field, "w-20")} value={v.unit} onChange={(e) => set(k, { unit: e.target.value as "count" | "pct" })} aria-label={`${label}: son yoki foiz`}>
                                  <option value="count">son</option>
                                  <option value="pct">%</option>
                                </select>
                              </label>
                            </div>
                            {v.unit === "count" ? (
                              <label className="flex flex-col gap-0.5 text-2xs text-muted">
                                Birlik
                                <input className={field} maxLength={40} placeholder="masalan: tadbir" value={v.unitLabel} onChange={(e) => set(k, { unitLabel: e.target.value })} aria-label={`${label}: birlik`} />
                              </label>
                            ) : null}
                            {v.rule === "steps" ? (
                              <label className="flex flex-col gap-0.5 text-2xs text-muted">
                                Pog&apos;onalar (ko&apos;rsatkich:ball, …)
                                <input className={field} placeholder={`1:${Math.round(c.max / 3)}, 3:${Math.round((2 * c.max) / 3)}, 5:${c.max}`} value={v.steps} onChange={(e) => set(k, { steps: e.target.value })} aria-label={`${label}: pog'onalar`} />
                              </label>
                            ) : null}
                            {v.rule === "per_unit" ? (
                              <div className="grid grid-cols-2 gap-1">
                                <label className="flex min-w-0 flex-col gap-0.5 text-2xs text-muted">
                                  Ball / birlik
                                  <input className={field} inputMode="decimal" value={v.perUnit} onChange={(e) => set(k, { perUnit: e.target.value })} aria-label={`${label}: birlik uchun ball`} />
                                </label>
                                <label className="flex min-w-0 flex-col gap-0.5 text-2xs text-muted">
                                  Chegara (≤ {c.max})
                                  <input className={field} inputMode="decimal" value={v.cap} onChange={(e) => set(k, { cap: e.target.value })} aria-label={`${label}: chegara`} />
                                </label>
                              </div>
                            ) : null}
                            {c.kind === "manual_scale" ? (
                              <label className="inline-flex items-center gap-2 text-2xs text-muted">
                                <input type="checkbox" checked={v.suggest} onChange={(e) => set(k, { suggest: e.target.checked })} />
                                Komissiyaga tavsiya ball ko&apos;rsatilsin
                              </label>
                            ) : null}
                            <label className="flex flex-col gap-0.5 text-2xs text-muted">
                              Izoh (ixtiyoriy)
                              <input className={field} maxLength={300} value={v.note} onChange={(e) => set(k, { note: e.target.value })} aria-label={`${label}: izoh`} />
                            </label>
                          </>
                        ) : (
                          <p className="m-0 text-2xs text-subtle">Model qoidasi amal qiladi</p>
                        )}
                      </fieldset>
                    );
                  })}
                </div>
              )}
            </article>
          ))}
        </section>
      ))}
    </form>
  );
}
