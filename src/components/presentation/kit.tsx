import { CountUp } from "./CountUp";
import { C, type NumFormat, type Zone, zoneColor, zoneMark, zoneWord } from "./theme";
import { Sparkline } from "./viz";

/*
 * D-132 · Taqdimot bloklari (docs/design/presentation-spec.md §2–§5): slayd ramkasi (eyebrow · H1 xulosa · kontent · footer),
 * stat, qahramon raqam, raqamlangan masalalar ro'yxati, ijobiy faktlar, ma'lumot holati, hisobot jadvali.
 * Panellar standartda yo'q (to'g'ridan-to'g'ri sahnada); chegarali `surface` faqat mustaqil bloklarni ajratishda.
 */

const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(" ");

export type TableSpec = { caption: string; columns: string[]; rows: (string | number | null)[][] };

/** 1920×1080 slayd ramkasi: safe-area 120/96, kontent zonasi ~ y 300–960, footer y 992–1032. */
export function SlideFrame({ eyebrow, headline, no, total, footer, children }: { eyebrow: string; headline: React.ReactNode; no: number; total: number; footer: string; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col px-[120px] pb-[120px] pt-[96px]">
      <header className="pa-in">
        <p className="text-[20px] font-semibold uppercase leading-none tracking-[0.16em] text-[var(--p-accent)]">{eyebrow}</p>
        <h2 className="mt-5 max-w-[1376px] text-[56px] font-bold leading-[1.1] tracking-[-0.02em] text-[var(--p-t1)]">{headline}</h2>
      </header>
      <div className="mt-12 flex min-h-0 flex-1 flex-col">{children}</div>
      <SlideFooter no={no} total={total} text={footer} />
    </div>
  );
}

export function SlideFooter({ no, total, text }: { no: number; total: number; text: string }) {
  return (
    <footer className="absolute inset-x-[120px] bottom-[48px] flex items-center justify-between gap-8 text-[20px] leading-none text-[var(--p-t3)]">
      <span className="min-w-0 truncate">{text}</span>
      <span className="shrink-0 tabular-nums">
        <span className="text-[var(--p-t2)]">{String(no).padStart(2, "0")}</span> / {String(total).padStart(2, "0")}
      </span>
    </footer>
  );
}

/** Headline'dagi asosiy raqam (accent yoki semantika). */
export const Hl = ({ children, tone }: { children: React.ReactNode; tone?: Zone | "accent" }) => (
  <span className="tabular-nums" style={{ color: !tone || tone === "accent" ? C.accent : zoneColor(tone) }}>
    {children}
  </span>
);

/** Holat: 12 px nuqta + belgi/matn (rang yolg'iz emas). */
export function Status({ zone, text }: { zone: Zone; text?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-[20px] font-semibold" style={{ color: zoneColor(zone) }}>
      <span aria-hidden className="inline-block size-[12px] rounded-full" style={{ background: zoneColor(zone) }} />
      {zoneMark(zone)} {text ?? zoneWord(zone)}
    </span>
  );
}

export type StatProps = {
  label: string;
  value: number | null;
  format: NumFormat;
  /** count-up o'rniga tayyor matn */
  display?: string;
  unit?: string;
  note?: React.ReactNode;
  zone?: Zone;
  zoneText?: string;
  /** Raqam rangi (semantika) */
  tone?: Zone;
  spark?: (number | null)[];
  size?: 64 | 96;
  boxed?: boolean;
};

export function Stat({ label, value, format, display, unit, note, zone, zoneText, tone, spark, size = 64, boxed }: StatProps) {
  return (
    <div className={cx("pa-in flex min-w-0 flex-col", boxed && "rounded-[20px] border p-8")} style={boxed ? { borderColor: C.border, background: C.surface } : undefined}>
      <p className="truncate py-0.5 text-[24px] font-medium leading-[1.3] text-[var(--p-t2)]" title={label}>
        {label}
      </p>
      <div className="mt-3 flex items-end justify-between gap-4">
        <p className="whitespace-nowrap font-bold leading-none tracking-[-0.03em] tabular-nums" style={{ fontSize: size, color: tone ? zoneColor(tone) : C.t1 }}>
          {display ?? <CountUp value={value} format={format} />}
          {unit ? <span className="ml-[0.15em] text-[0.42em] font-medium tracking-normal text-[var(--p-t2)]">{unit}</span> : null}
        </p>
        {spark && size === 64 ? <Sparkline values={spark} /> : null}
      </div>
      {spark && size === 96 ? (
        <div className="mt-3">
          <Sparkline values={spark} />
        </div>
      ) : null}
      <div className="mt-4 flex min-h-[28px] flex-wrap items-center gap-x-4 gap-y-1">
        {zone ? <Status zone={zone} text={zoneText} /> : null}
        {note ? <span className="text-[20px] text-[var(--p-t3)]">{note}</span> : null}
      </div>
    </div>
  );
}

/** Qahramon raqam (display 160). */
export function Hero({ value, format, display, unit, caption, tone }: { value: number | null; format: NumFormat; display?: string; unit?: string; caption: React.ReactNode; tone?: Zone }) {
  return (
    <div className="pa-in">
      <p className="whitespace-nowrap text-[160px] font-bold leading-none tracking-[-0.04em] tabular-nums" style={{ color: tone ? zoneColor(tone) : C.t1 }}>
        {display ?? <CountUp value={value} format={format} />}
        {unit ? <span className="ml-[0.15em] text-[0.4em] font-medium tracking-normal text-[var(--p-t2)]">{unit}</span> : null}
      </p>
      <p className="mt-3 text-[28px] font-medium text-[var(--p-t2)]">{caption}</p>
    </div>
  );
}

/** Kichik ma'lumot qatorlari (qahramon raqam ostida). */
export function Facts({ items }: { items: { k: string; v: React.ReactNode }[] }) {
  return (
    <dl className="pa-in flex flex-col gap-3 border-t pt-6" style={{ borderColor: C.border }}>
      {items.map((x) => (
        <div key={x.k} className="flex items-baseline justify-between gap-6">
          <dt className="text-[24px] text-[var(--p-t2)]">{x.k}</dt>
          <dd className="whitespace-nowrap text-[28px] font-semibold tabular-nums text-[var(--p-t1)]">{x.v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ChartTitle({ children, unit }: { children: React.ReactNode; unit?: string }) {
  return (
    <h3 className="pa-in mb-6 text-[32px] font-semibold leading-tight tracking-[-0.01em] text-[var(--p-t1)]">
      {children}
      {unit ? <span className="ml-3 text-[24px] font-medium text-[var(--p-t3)]">{unit}</span> : null}
    </h3>
  );
}

export type Issue = { key: string; label: string; value: string; zone: Zone; sub?: string; action?: string };

/** S11 — raqamlangan masalalar (№ · masala · katta semantik raqam · izoh ▸ keyingi qadam). */
export function IssueList({ items }: { items: Issue[] }) {
  return (
    <ol className="flex flex-col">
      {items.map((x, i) => (
        <li key={x.key} className="pa-in grid grid-cols-[56px_minmax(0,1fr)_auto] items-start gap-x-6 border-b py-5" style={{ borderColor: C.border, ...{ animationDelay: `${Math.min(i, 8) * 40}ms` } }}>
          <span className="text-[32px] font-bold leading-none tabular-nums text-[var(--p-t3)]">{i + 1}</span>
          <div className="min-w-0">
            <p className="truncate py-0.5 text-[28px] font-semibold leading-[1.3] text-[var(--p-t1)]">{x.label}</p>
            {x.sub || x.action ? (
              <p className="mt-1 line-clamp-2 py-0.5 text-[20px] leading-[1.3] text-[var(--p-t3)]">
                {x.sub}
                {x.sub && x.action ? " · " : ""}
                {x.action ? <span className="text-[var(--p-t2)]">▸ {x.action}</span> : null}
              </p>
            ) : null}
          </div>
          <span className="flex items-center gap-3 whitespace-nowrap text-[40px] font-bold leading-none tabular-nums" style={{ color: zoneColor(x.zone) }}>
            <span aria-hidden className="text-[24px]">{zoneMark(x.zone)}</span>
            {x.value}
            <span className="sr-only">({zoneWord(x.zone)})</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** S12 — ijobiy faktlar: raqam (48, good) + bir qator. */
export function PositiveList({ items }: { items: { key: string; value: string; text: string }[] }) {
  return (
    <ul className="flex flex-col gap-7">
      {items.map((x, i) => (
        <li key={x.key} className="pa-in grid grid-cols-[220px_minmax(0,1fr)] items-baseline gap-6" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
          <span className="whitespace-nowrap text-right text-[48px] font-bold leading-none tabular-nums text-[var(--p-good)]">{x.value}</span>
          <span className="text-[26px] leading-snug text-[var(--p-t2)]">{x.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** S12 — ma'lumot holati: ✓ mavjud / ○ yo'q. */
export function StatusList({ items }: { items: { key: string; ok: boolean; name: string; detail: string }[] }) {
  return (
    <ul className="flex flex-col gap-5">
      {items.map((x, i) => (
        <li key={x.key} className="pa-in grid grid-cols-[32px_minmax(0,1fr)] gap-4" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
          <span aria-hidden className="text-[26px] font-bold leading-tight" style={{ color: x.ok ? C.good : C.t3 }}>
            {x.ok ? "✓" : "○"}
          </span>
          <div className="min-w-0">
            <p className="text-[24px] font-medium leading-tight text-[var(--p-t1)]">
              {x.name}
              <span className="sr-only">{x.ok ? " — mavjud" : " — mavjud emas"}</span>
            </p>
            <p className="mt-1 text-[20px] leading-snug text-[var(--p-t3)]">{x.detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Hisobot rejimidagi ilova jadvali (kanvasdan tashqarida, haqiqiy o'lchamda). */
export function DarkTable({ t }: { t: TableSpec }) {
  return (
    <div className="overflow-auto rounded-xl border" style={{ borderColor: C.border }}>
      <table className="w-full text-left text-[14px]">
        <caption className="px-3 py-2 text-left text-[14px] font-semibold text-[var(--p-t2)]">{t.caption}</caption>
        <thead style={{ background: C.surface2 }} className="text-[var(--p-t2)]">
          <tr>
            {t.columns.map((c, i) => (
              <th key={i} scope="col" className={cx("px-3 py-2 font-medium", i > 0 && "text-right")}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {t.rows.map((r, i) => (
            <tr key={i} className="border-t" style={{ borderColor: C.border }}>
              {r.map((v, j) =>
                j === 0 ? (
                  <th key={j} scope="row" className="px-3 py-1.5 font-normal text-[var(--p-t1)]">
                    {v ?? "—"}
                  </th>
                ) : (
                  <td key={j} className="px-3 py-1.5 text-right tabular-nums text-[var(--p-t1)]">
                    {v ?? "—"}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
