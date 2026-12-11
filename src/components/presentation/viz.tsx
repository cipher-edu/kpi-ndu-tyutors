import { C } from "./theme";

/*
 * D-132 · Taqdimot grafiklari (paketsiz HTML/SVG, Server Component) — docs/design/presentation-spec.md §6.
 * Tekis ranglar (gradient/glow yo'q), bar uchi radius 6 faqat erkin uchida, to'g'ridan-to'g'ri yorliqlar (legend'siz), min matn 20 px.
 * Kirish animatsiyasi `presentation.css` (.pa-gx/.pa-gy/.pa-draw/.pa-in, 600 ms easeOutQuint, stagger 40 ms, max 8; reduced-motion/print — yo'q).
 * Tooltip (.pa-tip) faqat "Hisobot" rejimida; `role="img"` + aria-label — xulosa, to'liq jadval hisobotda/eksportda.
 */

const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(" ");
export const stagger = (i: number) => ({ animationDelay: `${Math.min(i, 8) * 40}ms` });

export function Tip({ children }: { children: React.ReactNode }) {
  return (
    <span role="tooltip" className="pa-tip">
      {children}
    </span>
  );
}

export function Dot({ color, size = 10 }: { color: string; size?: number }) {
  return <span aria-hidden className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: color }} />;
}

/* ───────── gorizontal bar / bullet bar ───────── */
export type BarItem = {
  key: string;
  label: string;
  /** To'liq nom (tooltip) */
  title?: string;
  dot?: string;
  value: number | null;
  display: string;
  color?: string;
  /** O'ng ustundagi qo'shimcha (masalan "16 t.") */
  extra?: React.ReactNode;
};

export function HBar({
  items,
  label,
  max,
  track = false,
  norm,
  labelW = 300,
  extraW = 0,
  barH = 28,
  gap = 20,
}: {
  items: BarItem[];
  label: string;
  max?: number;
  track?: boolean;
  norm?: { value: number; label: string };
  labelW?: number;
  extraW?: number;
  barH?: number;
  gap?: number;
}) {
  const top = max ?? (Math.max(0, ...items.map((i) => i.value ?? 0)) || 1);
  if (!items.length) return null;
  const cols = `${labelW}px minmax(0,1fr)${extraW ? ` ${extraW}px` : ""}`;
  return (
    <ul role="img" aria-label={`${label}: ${items.map((i) => `${i.title ?? i.label} ${i.display}`).join("; ")}`} className="flex flex-col" style={{ gap, paddingTop: norm ? 34 : 0 }}>
      {items.map((it, i) => {
        const w = it.value === null ? 0 : Math.max(0.4, Math.min(100, (it.value / top) * 100));
        const inside = w >= 72;
        return (
          <li key={it.key} className="grid items-center gap-6" style={{ gridTemplateColumns: cols }}>
            <span className="flex min-w-0 items-center justify-end gap-3 text-[24px] font-medium text-[var(--p-t2)]" title={it.title}>
              <span className="truncate py-0.5 leading-[1.3]">{it.label}</span>
              {it.dot ? <Dot color={it.dot} /> : null}
            </span>
            <span className="pa-hover relative flex items-center" style={{ height: barH }}>
              {track ? <span aria-hidden className="absolute inset-0" style={{ background: C.track, borderRadius: "0 6px 6px 0" }} /> : null}
              <span aria-hidden className="pa-gx relative h-full" style={{ width: `${w}%`, background: it.color ?? C.neutral, borderRadius: "0 6px 6px 0", ...stagger(i) }}>
                {inside ? <span className="absolute inset-y-0 right-3 flex items-center text-[24px] font-semibold tabular-nums" style={{ color: !it.color || it.color === C.neutral ? C.t1 : C.onBar }}>{it.display}</span> : null}
              </span>
              {!inside ? <span className="pa-in relative ml-3 whitespace-nowrap text-[24px] font-semibold tabular-nums text-[var(--p-t1)]" style={stagger(i)}>{it.display}</span> : null}
              {norm ? (
                <span aria-hidden className="absolute" style={{ left: `calc(${(norm.value / top) * 100}% - 1.5px)`, top: (barH - 40) / 2, width: 3, height: 40, background: C.t2 }}>
                  {i === 0 ? <span className="absolute bottom-[46px] left-1/2 -translate-x-1/2 whitespace-nowrap text-[20px] text-[var(--p-t3)]">{norm.label}</span> : null}
                </span>
              ) : null}
              <Tip>
                {it.title ?? it.label}: {it.display}
              </Tip>
            </span>
            {extraW ? <span className="text-[20px] leading-tight tabular-nums text-[var(--p-t3)]">{it.extra}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}

/* ───────── dumbbell (oldingi ○ → joriy ●), kesilgan o'q ───────── */
export type DumbItem = { key: string; label: string; title?: string; dot?: string; cur: number | null; prev: number | null; color: string };

export function Dumbbell({
  items,
  label,
  min,
  max,
  ticks,
  fmt,
  deltaFmt,
  prevLabel,
  curLabel,
  labelW = 300,
  rightW = 210,
  rowH = 60,
}: {
  items: DumbItem[];
  label: string;
  min: number;
  max: number;
  ticks: number[];
  fmt: (v: number) => string;
  deltaFmt: (d: number) => string;
  prevLabel: string;
  curLabel: string;
  labelW?: number;
  rightW?: number;
  rowH?: number;
}) {
  const pos = (v: number) => `${((Math.max(min, Math.min(max, v)) - min) / (max - min)) * 100}%`;
  const gap = 24;
  return (
    <div role="img" aria-label={`${label}: ${items.map((i) => `${i.title ?? i.label} ${i.cur === null ? "—" : fmt(i.cur)} (${prevLabel}: ${i.prev === null ? "—" : fmt(i.prev)})`).join("; ")}`} className="relative">
      <div className="grid" style={{ gridTemplateColumns: `${labelW}px minmax(0,1fr) ${rightW}px`, columnGap: gap }}>
        <span />
        <div className="relative h-[34px]">
          {ticks.map((t) => (
            <span key={t} className="absolute top-0 -translate-x-1/2 text-[20px] tabular-nums text-[var(--p-t3)]" style={{ left: pos(t) }}>
              {t}%
            </span>
          ))}
        </div>
        <span />
      </div>
      <div className="relative">
        <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: labelW + gap, right: rightW + gap }}>
          {ticks.map((t) => (
            <span key={t} className="absolute inset-y-0 w-px" style={{ left: pos(t), background: C.grid }} />
          ))}
        </div>
        <ul className="relative">
          {items.map((it, i) => {
            const d = it.cur !== null && it.prev !== null ? it.cur - it.prev : null;
            const lo = it.cur !== null && it.prev !== null ? Math.min(it.cur, it.prev) : null;
            const hi = it.cur !== null && it.prev !== null ? Math.max(it.cur, it.prev) : null;
            const dc = d === null || Math.abs(d) < 0.05 ? C.t3 : d > 0 ? C.good : C.bad;
            return (
              <li key={it.key} className="grid items-center" style={{ gridTemplateColumns: `${labelW}px minmax(0,1fr) ${rightW}px`, columnGap: gap, height: rowH }}>
                <span className="flex min-w-0 items-center justify-end gap-3 text-[24px] font-medium text-[var(--p-t2)]" title={it.title}>
                  <span className="truncate py-0.5 leading-[1.3]">{it.label}</span>
                  {it.dot ? <Dot color={it.dot} /> : null}
                </span>
                <span className="pa-hover pa-in relative h-full" style={stagger(i)}>
                  {lo !== null && hi !== null ? <span aria-hidden className="absolute top-1/2 h-[4px] -translate-y-1/2 rounded-full" style={{ left: pos(lo), right: `calc(100% - ${pos(hi)})`, background: dc }} /> : null}
                  {it.prev !== null ? <span aria-hidden className="absolute top-1/2 size-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px]" style={{ left: pos(it.prev), borderColor: C.prev, background: C.bg }} /> : null}
                  {it.cur !== null ? <span aria-hidden className="absolute top-1/2 size-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: pos(it.cur), background: it.color }} /> : null}
                  <Tip>
                    {it.title ?? it.label}: {it.cur === null ? "—" : fmt(it.cur)} · {prevLabel}: {it.prev === null ? "—" : fmt(it.prev)}
                  </Tip>
                </span>
                <span className="flex items-baseline gap-3 whitespace-nowrap tabular-nums">
                  <span className="text-[24px] font-semibold text-[var(--p-t1)]">{it.cur === null ? "—" : fmt(it.cur)}</span>
                  {d !== null ? <span className="text-[20px] font-semibold" style={{ color: dc }}>{deltaFmt(d)}</span> : null}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <p className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-1 text-[20px] text-[var(--p-t3)]" style={{ paddingLeft: labelW + gap }}>
        <span>≈ o&apos;q {min}% dan boshlanadi</span>
        <span className="flex items-center gap-2">
          <span aria-hidden className="inline-block size-[14px] rounded-full border-[3px]" style={{ borderColor: C.prev }} /> {prevLabel}
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden className="inline-block size-[16px] rounded-full" style={{ background: C.t2 }} /> {curLabel}
        </span>
      </p>
    </div>
  );
}

/* ───────── lollipop (reyting) ───────── */
export type LollyItem = { key: string; label: string; title?: string; dot?: string; value: number | null; display: string; rank: number | null; focus?: boolean; sub?: string };

export function Lollipop({ items, label, max, norm, labelW = 300, rowH = 66 }: { items: LollyItem[]; label: string; max: number; norm?: { value: number; label: string }; labelW?: number; rowH?: number }) {
  return (
    <ul role="img" aria-label={`${label}: ${items.map((i) => `${i.rank ?? "—"}. ${i.title ?? i.label} ${i.display}`).join("; ")}`} className="flex flex-col" style={{ paddingTop: norm ? 34 : 0 }}>
      {items.map((it, i) => {
        const w = it.value === null ? 0 : Math.max(0, Math.min(100, (it.value / max) * 100));
        return (
          <li key={it.key} className="grid items-center gap-5" style={{ gridTemplateColumns: `48px ${labelW}px minmax(0,1fr) 96px`, height: rowH }}>
            <span className="text-right text-[32px] font-bold tabular-nums" style={{ color: it.focus ? C.accent : C.t3 }}>
              {it.rank ?? "—"}
            </span>
            <span className="min-w-0" title={it.title}>
              <span className="flex items-center gap-3 text-[24px] font-medium text-[var(--p-t1)]">
                {it.dot ? <Dot color={it.dot} /> : null}
                <span className="truncate py-0.5 leading-[1.3]">{it.label}</span>
              </span>
              {it.sub ? <span className="block truncate pl-[22px] text-[20px] text-[var(--p-t3)]">{it.sub}</span> : null}
            </span>
            <span className="pa-hover relative h-[20px]">
              <span aria-hidden className="pa-gx absolute top-1/2 h-[3px] -translate-y-1/2" style={{ width: `${w}%`, background: C.neutral, ...stagger(i) }} />
              <span aria-hidden className="pa-in absolute top-1/2 size-[20px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${w}%`, background: it.focus ? C.accent : C.neutral, ...stagger(i) }} />
              {norm && i === 0 ? <span className="absolute bottom-[44px] -translate-x-1/2 whitespace-nowrap text-[20px] text-[var(--p-t3)]" style={{ left: `${(norm.value / max) * 100}%` }}>{norm.label}</span> : null}
              {norm ? <span aria-hidden className="absolute top-1/2 h-[40px] w-[3px] -translate-y-1/2" style={{ left: `${(norm.value / max) * 100}%`, background: C.t2 }} /> : null}
              <Tip>
                {it.title ?? it.label}: {it.display}
              </Tip>
            </span>
            <span className="text-right text-[24px] font-semibold tabular-nums text-[var(--p-t1)]">{it.display}</span>
          </li>
        );
      })}
    </ul>
  );
}

/* ───────── 100% stacked bar (donut o'rniga) ───────── */
export type Part = { key: string; label: string; value: number; color: string };

export function Stacked100({ title, parts, label, height = 32 }: { title: string; parts: Part[]; label: string; height?: number }) {
  const sum = parts.reduce((a, p) => a + p.value, 0);
  const clean = parts.filter((p) => p.value > 0);
  if (!sum) return null;
  const share = (v: number) => `${((v / sum) * 100).toFixed(1).replace(".", ",")}%`;
  return (
    <div role="img" aria-label={`${label}: ${clean.map((p) => `${p.label} ${share(p.value)}`).join(", ")}`}>
      <p className="mb-2 text-[20px] font-semibold uppercase tracking-[0.12em] text-[var(--p-t3)]">{title}</p>
      <div className="pa-gx flex w-full gap-[2px] overflow-hidden" style={{ height }}>
        {clean.map((p, i) => (
          <span
            key={p.key}
            className="pa-hover relative h-full"
            style={{ width: `${(p.value / sum) * 100}%`, background: p.color, borderRadius: i === clean.length - 1 ? "0 6px 6px 0" : undefined }}
          >
            <Tip>
              {p.label}: {share(p.value)}
            </Tip>
          </span>
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1">
        {clean.map((p, i) => (
          <li key={p.key} className="flex items-center gap-2 whitespace-nowrap text-[22px]">
            <span aria-hidden className="inline-block size-[12px] rounded-[3px]" style={{ background: p.color }} />
            <span className={i === 0 ? "font-semibold text-[var(--p-t1)]" : "text-[var(--p-t2)]"}>{p.label}</span>
            <span className={cx("tabular-nums", i === 0 ? "font-semibold text-[var(--p-t1)]" : "text-[var(--p-t2)]")}>{share(p.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ───────── gauge 270° ───────── */
export function Gauge270({ value, color, label, size = 360, norm, center, sub }: { value: number | null; color: string; label: string; size?: number; norm?: number; center: React.ReactNode; sub?: React.ReactNode }) {
  const v = value === null ? 0 : Math.max(0, Math.min(100, value));
  const sw = 28;
  const r = size / 2 - sw / 2 - 2;
  const c = size / 2;
  const pt = (deg: number) => [c + r * Math.cos((deg * Math.PI) / 180), c + r * Math.sin((deg * Math.PI) / 180)] as const;
  const [x0, y0] = pt(135);
  const [x1, y1] = pt(45);
  const d = `M ${x0} ${y0} A ${r} ${r} 0 1 1 ${x1} ${y1}`;
  const h = Math.ceil(c + r * Math.sin(Math.PI / 4) + sw / 2 + 2);
  const na = norm !== undefined ? 135 + (norm / 100) * 270 : null;
  return (
    <div className="relative" style={{ width: size, height: h }} role="img" aria-label={`${label}: ${value === null ? "ma'lumot yo'q" : `${v.toFixed(1).replace(".", ",")}%`}`}>
      <svg width={size} height={h} viewBox={`0 0 ${size} ${h}`} aria-hidden>
        <path d={d} fill="none" stroke={C.track} strokeWidth={sw} strokeLinecap="butt" />
        {value !== null ? <path d={d} fill="none" stroke={color} strokeWidth={sw} strokeLinecap="butt" pathLength={100} strokeDasharray={`${v} 100`} className="pa-draw" /> : null}
        {na !== null ? (
          <line
            x1={c + (r - sw / 2 - 6) * Math.cos((na * Math.PI) / 180)}
            y1={c + (r - sw / 2 - 6) * Math.sin((na * Math.PI) / 180)}
            x2={c + (r + sw / 2 + 6) * Math.cos((na * Math.PI) / 180)}
            y2={c + (r + sw / 2 + 6) * Math.sin((na * Math.PI) / 180)}
            stroke={C.t2}
            strokeWidth={4}
          />
        ) : null}
      </svg>
      <div className="absolute inset-x-0 flex flex-col items-center" style={{ top: c - 56 }}>
        <span className="text-[88px] font-bold leading-none tracking-[-0.03em] tabular-nums text-[var(--p-t1)]">{center}</span>
        {sub ? <span className="mt-2 text-[24px] text-[var(--p-t2)]">{sub}</span> : null}
      </div>
    </div>
  );
}

/* ───────── heatmap (fakultet × kurs) ───────── */
export type HeatCell = { v: number | null; text: string; hatch?: boolean; tip: string };

export function Heatmap({
  rows,
  cols,
  cell,
  scale,
  domain,
  legend,
  label,
  labelW = 300,
  cellH = 64,
}: {
  rows: { key: string; label: string; title?: string; dot?: string }[];
  cols: { key: string; label: string }[];
  cell: (row: string, col: string) => HeatCell;
  scale: readonly string[];
  domain: [number, number];
  legend: [string, string];
  label: string;
  labelW?: number;
  cellH?: number;
}) {
  const step = (v: number) => (domain[1] > domain[0] ? Math.max(0, Math.min(scale.length - 1, Math.floor(((v - domain[0]) / (domain[1] - domain[0])) * scale.length))) : 2);
  if (!rows.length || !cols.length) return null;
  return (
    <div role="img" aria-label={label}>
      <div className="grid gap-[4px]" style={{ gridTemplateColumns: `${labelW}px repeat(${cols.length}, minmax(0,1fr))` }}>
        <span />
        {cols.map((c) => (
          <span key={c.key} className="pb-2 text-center text-[20px] font-medium text-[var(--p-t3)]">
            {c.label}
          </span>
        ))}
        {rows.map((r, ri) => (
          <HeatRow key={r.key} r={r} ri={ri} cols={cols} cell={cell} scale={scale} step={step} cellH={cellH} />
        ))}
      </div>
      <div className="mt-5 flex items-center justify-end gap-3 text-[20px] text-[var(--p-t3)]">
        <span>{legend[0]}</span>
        <span className="flex gap-[3px]">
          {scale.map((c) => (
            <span key={c} className="h-[16px] w-[44px] rounded-[3px]" style={{ background: c }} />
          ))}
        </span>
        <span>{legend[1]}</span>
        <span className="pa-hatch ml-6 h-[16px] w-[44px] rounded-[3px]" />
        <span>n&lt;30</span>
      </div>
    </div>
  );
}

function HeatRow({
  r,
  ri,
  cols,
  cell,
  scale,
  step,
  cellH,
}: {
  r: { key: string; label: string; title?: string; dot?: string };
  ri: number;
  cols: { key: string; label: string }[];
  cell: (row: string, col: string) => HeatCell;
  scale: readonly string[];
  step: (v: number) => number;
  cellH: number;
}) {
  return (
    <>
      <span className="flex min-w-0 items-center justify-end gap-3 pr-2 text-[24px] font-medium text-[var(--p-t2)]" title={r.title}>
        <span className="truncate py-0.5 leading-[1.3]">{r.label}</span>
        {r.dot ? <Dot color={r.dot} /> : null}
      </span>
      {cols.map((c) => {
        const x = cell(r.key, c.key);
        const s = x.v !== null && !x.hatch ? step(x.v) : null;
        return (
          <span
            key={c.key}
            className={cx("pa-in pa-hover relative grid place-items-center rounded-[6px] text-[22px] font-semibold tabular-nums", x.hatch && "pa-hatch")}
            style={{ height: cellH, background: s !== null ? scale[s] : undefined, color: s !== null && s >= 3 ? "#0A0F1C" : "#F5F7FB", ...stagger(ri) }}
          >
            {x.hatch ? <span className="text-[20px] font-normal text-[var(--p-t3)]">n&lt;30</span> : x.v === null ? <span className="text-[var(--p-t3)]">·</span> : x.text}
            <Tip>{x.tip}</Tip>
          </span>
        );
      })}
    </>
  );
}

/* ───────── sparkline (≥ 3 nuqta) ───────── */
export function Sparkline({ values, w = 160, h = 40 }: { values: (number | null)[]; w?: number; h?: number }) {
  const pts = values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v !== null);
  if (pts.length < 3) return null;
  const min = Math.min(...pts.map((p) => p.v));
  const max = Math.max(...pts.map((p) => p.v));
  const x = (i: number) => (values.length > 1 ? (i / (values.length - 1)) * (w - 10) + 5 : w / 2);
  const y = (v: number) => (max > min ? h - 5 - ((v - min) / (max - min)) * (h - 10) : h / 2);
  const last = pts.at(-1)!;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="pa-in">
      <polyline points={pts.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")} fill="none" stroke={C.t2} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(last.i)} cy={y(last.v)} r={4} fill={C.accent} />
    </svg>
  );
}

/* ───────── histogram (yuklama) ───────── */
export type Bin = { key: string; label: string; n: number; kind: "norm" | "bad" | "warn" | "neutral" };

export function Histogram({ bins, label, height = 440, caption }: { bins: Bin[]; label: string; height?: number; caption?: string }) {
  const top = Math.max(1, ...bins.map((b) => b.n));
  const col = (k: Bin["kind"]) => (k === "norm" ? C.accent : k === "bad" ? C.bad : k === "warn" ? C.warn : C.neutral);
  return (
    <div role="img" aria-label={`${label}: ${bins.map((b) => `${b.label} — ${b.n}`).join("; ")}`}>
      <div className="flex items-end border-b" style={{ height, borderColor: C.borderStrong }}>
        {bins.map((b, i) => (
          <div key={b.key} className="relative flex h-full flex-1 flex-col items-center justify-end" style={{ background: b.kind === "norm" ? C.accentSoft : undefined }}>
            {b.kind === "norm" ? <span className="absolute top-3 text-[20px] font-semibold uppercase tracking-[0.12em] text-[var(--p-accent)]">me&apos;yor</span> : null}
            <span className="pa-in mb-2 text-[32px] font-bold tabular-nums text-[var(--p-t1)]" style={stagger(i)}>
              {b.n}
            </span>
            <span className="pa-gy pa-hover relative w-[80%]" style={{ height: `${Math.max(b.n ? 4 : 0, (b.n / top) * (height - 110))}px`, background: col(b.kind), borderRadius: "6px 6px 0 0", ...stagger(i) }}>
              <Tip>
                {b.label}: {b.n} tyutor
              </Tip>
            </span>
          </div>
        ))}
      </div>
      <div className="flex">
        {bins.map((b) => (
          <span key={b.key} className="flex-1 pt-3 text-center text-[24px] tabular-nums text-[var(--p-t2)]">
            {b.label}
          </span>
        ))}
      </div>
      {caption ? <p className="mt-2 text-center text-[20px] text-[var(--p-t3)]">{caption}</p> : null}
    </div>
  );
}

/* ───────── chiziq (≥ 3 davr) ───────── */
export function LineChart({ labels, series, max = 100, w = 900, h = 380, label }: { labels: string[]; series: { key: string; label: string; color: string; values: (number | null)[] }[]; max?: number; w?: number; h?: number; label: string }) {
  const padL = 56;
  const padR = 200;
  const padT = 20;
  const padB = 44;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const x = (i: number) => padL + (labels.length > 1 ? (i / (labels.length - 1)) * pw : pw / 2);
  const y = (v: number) => padT + ph - (Math.min(v, max) / max) * ph;
  const ticks = [0, max / 2, max];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" role="img" aria-label={`${label}: ${labels.map((l, i) => `${l} — ${series.map((s) => `${s.label} ${s.values[i] ?? "—"}`).join(", ")}`).join("; ")}`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={padL} x2={w - padR} y1={y(t)} y2={y(t)} stroke={C.grid} />
          <text x={padL - 12} y={y(t)} dy="0.32em" textAnchor="end" fontSize={20} fill={C.t3}>
            {t}
          </text>
        </g>
      ))}
      {labels.map((l, i) => (
        <text key={l} x={x(i)} y={h - 10} textAnchor="middle" fontSize={20} fill={C.t3}>
          {l}
        </text>
      ))}
      {series.map((s) => {
        const pts = s.values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v !== null);
        if (pts.length < 3) return null;
        const last = pts.at(-1)!;
        return (
          <g key={s.key} className="pa-in">
            <polyline points={pts.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")} fill="none" stroke={s.color} strokeWidth={3} strokeLinejoin="round" />
            <circle cx={x(last.i)} cy={y(last.v)} r={5} fill={s.color} />
            <text x={x(last.i) + 14} y={y(last.v)} dy="0.32em" fontSize={22} fill={C.t1}>
              {s.label} {last.v.toFixed(1).replace(".", ",")}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* ───────── butterfly (2 guruh, umumiy shkala) ───────── */
export function Butterfly({
  rows,
  left,
  right,
  label,
  fmt,
}: {
  rows: { key: string; label: string; left: number; right: number }[];
  left: { label: string; color: string };
  right: { label: string; color: string };
  label: string;
  fmt: (v: number) => string;
}) {
  const top = Math.max(1, ...rows.flatMap((r) => [r.left, r.right]));
  return (
    <div role="img" aria-label={`${label}: ${rows.map((r) => `${r.label} — ${left.label} ${fmt(r.left)}, ${right.label} ${fmt(r.right)}`).join("; ")}`}>
      <div className="mb-4 grid grid-cols-[1fr_120px_1fr] text-[24px] font-semibold text-[var(--p-t1)]">
        <span className="flex items-center justify-end gap-3">
          {left.label} <Dot color={left.color} size={12} />
        </span>
        <span />
        <span className="flex items-center gap-3">
          <Dot color={right.color} size={12} /> {right.label}
        </span>
      </div>
      <ul className="flex flex-col gap-4">
        {rows.map((r, i) => (
          <li key={r.key} className="grid grid-cols-[1fr_120px_1fr] items-center">
            <span className="flex h-[28px] items-center justify-end">
              <span className="mr-3 text-[24px] font-semibold tabular-nums text-[var(--p-t1)]">{fmt(r.left)}</span>
              <span className="pa-gx-r h-full" style={{ width: `${(r.left / top) * 70}%`, background: left.color, borderRadius: "6px 0 0 6px", ...stagger(i) }} />
            </span>
            <span className="text-center text-[22px] text-[var(--p-t2)]">{r.label}</span>
            <span className="flex h-[28px] items-center">
              <span className="pa-gx h-full" style={{ width: `${(r.right / top) * 70}%`, background: right.color, borderRadius: "0 6px 6px 0", ...stagger(i) }} />
              <span className="ml-3 text-[24px] font-semibold tabular-nums text-[var(--p-t1)]">{fmt(r.right)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
