"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DarkTable, type TableSpec } from "./kit";

/*
 * D-132 · Taqdimot "pleyeri" (docs/design/presentation-spec.md §3, §7):
 *  - "Taqdimot" (standart): 1920×1080 kanvas ekranga masshtablanadi, letterbox = sahna foni; brauzer xromi yo'q —
 *    pastki markaziy overlay (2,5 s harakatsizlikda yashirinadi), filtrlar/eksport — ⚙ drawer, G — slaydlar to'ri.
 *    Klaviatura: → ← Space PgUp/PgDn Home End, 1–9, F (to'liq ekran), P (avto), G (to'r), Esc (yopish → hisobot).
 *    Avto-o'tish 8/12/20 s, oxirida to'xtaydi; klaviatura yoki boshqaruv paneli ustida pauza.
 *  - "Hisobot": xuddi shu slaydlar vertikal (kanvas kenglikka masshtablanadi) + har slayd ostida yig'iladigan ilova jadvallari.
 * Chop etish/PDF — har slayd 16:9 sahifa, oxirida ilova jadvallari (`presentation.css`). Rejim/slayd URL'da (`mode`, `slide`).
 */

export type DeckSlide = { id: string; title: string; content: React.ReactNode; tables: TableSpec[] };
type Mode = "report" | "slides";

const W = 1920;
const H = 1080;
const INTERVALS = [8, 12, 20] as const;
/** Boshqaruv paneli egallaydigan pastki zona (px): 6 + 40 + 2. */
const BAR_ZONE = 48;
const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(" ");

function syncUrl(mode: Mode, slide: number) {
  const u = new URL(window.location.href);
  u.searchParams.set("mode", mode);
  if (mode === "slides" && slide > 1) u.searchParams.set("slide", String(slide));
  else u.searchParams.delete("slide");
  window.history.replaceState(window.history.state, "", u.toString());
}

const I = {
  prev: "M15 18l-6-6 6-6",
  next: "M9 6l6 6-6 6",
  play: "M8 5v14l11-7z",
  pause: "M8 5h3v14H8zM13 5h3v14h-3z",
  full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  exit: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z",
  back: "M19 12H5M12 19l-7-7 7-7",
  report: "M4 6h16M4 12h16M4 18h10",
  close: "M6 6l12 12M18 6L6 18",
  download: "M12 4v12m0 0l-5-5m5 5l5-5M5 20h14",
};
function Svg({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
const btn = "inline-flex h-9 min-w-9 items-center justify-center gap-2 rounded-full px-2.5 text-[14px] font-medium text-[var(--p-t2)] hover:bg-white/10 hover:text-[var(--p-t1)] focus-visible:outline-2 focus-visible:outline-[var(--p-accent)] disabled:opacity-35";

export function Deck({
  slides,
  filters,
  initialMode,
  initialSlide,
  exportQuery,
  backHref,
  meta,
}: {
  slides: DeckSlide[];
  filters: React.ReactNode;
  initialMode: Mode;
  initialSlide: number;
  exportQuery: string;
  backHref: string;
  meta: React.ReactNode;
}) {
  const n = slides.length;
  const [mode, setMode] = useState<Mode>(initialMode);
  const [idx, setIdx] = useState(Math.min(Math.max(0, initialSlide - 1), n - 1));
  const [scale, setScale] = useState<number | null>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const [reportScale, setReportScale] = useState<number | null>(null);
  const [fs, setFs] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [grid, setGrid] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [interval, setIntervalSec] = useState<number>(12);
  const [idle, setIdle] = useState(false);
  const [barHover, setBarHover] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const reportBox = useRef<HTMLDivElement>(null);
  const idleTimer = useRef<number | undefined>(undefined);

  const go = useCallback(
    (i: number) => {
      const next = Math.min(Math.max(0, i), n - 1);
      setIdx(next);
      syncUrl("slides", next + 1);
    },
    [n],
  );

  const switchMode = useCallback(
    (m: Mode) => {
      setMode(m);
      setPlaying(false);
      syncUrl(m, idx + 1);
      if (m === "report" && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      if (m === "report") window.scrollTo(0, 0);
    },
    [idx],
  );

  const toggleFullscreen = useCallback(async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
      return;
    }
    if (mode !== "slides") {
      setMode("slides");
      syncUrl("slides", idx + 1);
    }
    await root.current?.requestFullscreen?.().catch(() => {});
  }, [idx, mode]);

  useEffect(() => {
    const on = () => setFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  // Masshtab: slayd rejimida — butun oyna (16:9 saqlanadi); hisobotda — konteyner kengligi.
  useLayoutEffect(() => {
    const fit = () => {
      // Overlay pastki 46 px da; kanvas footeri (kanvas pastidan 48·s) hech qachon u bilan ustma-ust tushmasin.
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const s = Math.max(0.1, Math.min(vw / W, vh / H, (vh - BAR_ZONE) / (H - 48)));
      let top = (vh - H * s) / 2;
      const gap = top + 48 * s;
      if (gap < BAR_ZONE) top = Math.max(0, top - (BAR_ZONE - gap));
      setScale(s);
      setPos({ left: (vw - W * s) / 2, top });
      if (reportBox.current) setReportScale(Math.min(1, reportBox.current.getBoundingClientRect().width / W));
    };
    fit();
    window.addEventListener("resize", fit);
    const ro = reportBox.current ? new ResizeObserver(fit) : null;
    if (reportBox.current) ro?.observe(reportBox.current);
    return () => {
      window.removeEventListener("resize", fit);
      ro?.disconnect();
    };
  }, [mode]);

  // Overlay: 2,5 s harakatsizlikda yashirinadi.
  const poke = useCallback(() => {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setIdle(true), 2500);
  }, []);
  useEffect(() => {
    if (mode !== "slides") return;
    poke();
    window.addEventListener("mousemove", poke);
    window.addEventListener("pointerdown", poke);
    return () => {
      window.removeEventListener("mousemove", poke);
      window.removeEventListener("pointerdown", poke);
      window.clearTimeout(idleTimer.current);
    };
  }, [mode, poke]);

  // Avto-o'tish (oxirida to'xtaydi).
  useEffect(() => {
    if (!playing || mode !== "slides" || barHover) return;
    if (idx >= n - 1) {
      setPlaying(false);
      return;
    }
    const t = window.setTimeout(() => go(idx + 1), interval * 1000);
    return () => window.clearTimeout(t);
  }, [playing, mode, idx, n, interval, go, barHover]);

  // Klaviatura.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") {
        if (grid) return setGrid(false);
        if (drawer) return setDrawer(false);
        if (mode === "slides" && !document.fullscreenElement) switchMode("report");
        return;
      }
      if (mode !== "slides" || drawer) return;
      poke();
      const nav = (to: number) => {
        e.preventDefault();
        setPlaying(false);
        go(to);
      };
      if (/^[1-9]$/.test(e.key)) return nav(Number(e.key) - 1);
      switch (e.key) {
        case "ArrowRight":
        case "PageDown":
          return nav(idx + 1);
        case " ":
          return nav(e.shiftKey ? idx - 1 : idx + 1);
        case "ArrowLeft":
        case "PageUp":
          return nav(idx - 1);
        case "Home":
          return nav(0);
        case "End":
          return nav(n - 1);
        case "f":
        case "F":
          e.preventDefault();
          void toggleFullscreen();
          return;
        case "p":
        case "P":
          e.preventDefault();
          setPlaying((p) => !p);
          return;
        case "g":
        case "G":
          e.preventDefault();
          setGrid((g) => !g);
          return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, idx, n, go, toggleFullscreen, switchMode, drawer, grid, poke]);

  const xlsx = `/api/v1/presentation/export?format=xlsx${exportQuery ? `&${exportQuery}` : ""}`;
  const csv = `/api/v1/presentation/export?format=csv${exportQuery ? `&${exportQuery}` : ""}`;
  const allTables = slides.flatMap((s) => s.tables.map((t) => ({ slide: s.title, t })));

  return (
    <div ref={root} data-mode={mode} data-theme="dark" className={cx("pres-root", mode === "slides" ? "fixed inset-0 overflow-hidden" : "min-h-dvh")}>
      {mode === "slides" ? (
        <main className="pres-stage absolute inset-0" aria-roledescription="taqdimot" aria-label="Slaydlar">
          <div
            className="pres-stage-inner absolute origin-top-left"
            style={{ width: W, height: H, left: pos.left, top: pos.top, transform: `scale(${scale ?? 0.5})`, opacity: scale === null ? 0 : 1 }}
          >
            {slides.map((s, i) => (
              <section
                key={s.id}
                id={`slide-${s.id}`}
                aria-roledescription="slayd"
                aria-label={`${i + 1} / ${n}: ${s.title}`}
                aria-hidden={i !== idx}
                className={cx("pres-slide", i === idx ? "pa-enter" : "hidden")}
              >
                {s.content}
              </section>
            ))}
            <div className="pres-noprint absolute inset-x-0 bottom-0 flex h-[3px] gap-[4px]" role="progressbar" aria-label="Taqdimot jarayoni" aria-valuemin={1} aria-valuemax={n} aria-valuenow={idx + 1}>
              {slides.map((s, i) => (
                <span key={s.id} className="relative h-full flex-1 overflow-hidden" style={{ background: "var(--p-track)" }}>
                  {i < idx || (i === idx && !playing) ? <span className="absolute inset-0" style={{ background: "var(--p-accent)" }} /> : null}
                  {i === idx && playing ? <span key={`${idx}-${interval}`} className="pa-fill absolute inset-y-0 left-0" style={{ background: "var(--p-accent)", animationDuration: `${interval}s`, animationPlayState: barHover ? "paused" : "running" }} /> : null}
                </span>
              ))}
            </div>
          </div>

          <nav
            aria-label="Taqdimot boshqaruvi"
            onMouseEnter={() => setBarHover(true)}
            onMouseLeave={() => setBarHover(false)}
            className={cx(
              "pres-noprint pres-bar absolute bottom-[6px] left-1/2 z-30 flex h-10 -translate-x-1/2 items-center gap-0.5 rounded-full border px-1.5 transition-opacity duration-200 focus-within:opacity-100",
              idle && !barHover && !drawer && !grid ? "pointer-events-none opacity-0" : "opacity-100",
            )}
          >
            <Link href={backHref} className={btn} title="Orqaga" aria-label="Orqaga">
              <Svg d={I.back} />
            </Link>
            <span className="mx-1 h-6 w-px bg-white/10 max-sm:hidden" aria-hidden />
            <button type="button" className={btn} onClick={() => go(idx - 1)} disabled={idx === 0} aria-label="Oldingi slayd">
              <Svg d={I.prev} />
            </button>
            <output aria-live="polite" className="min-w-[64px] text-center text-[15px] font-semibold tabular-nums text-[var(--p-t1)]">
              {String(idx + 1).padStart(2, "0")} / {String(n).padStart(2, "0")}
              <span className="sr-only">: {slides[idx]?.title}</span>
            </output>
            <button type="button" className={btn} onClick={() => go(idx + 1)} disabled={idx === n - 1} aria-label="Keyingi slayd">
              <Svg d={I.next} />
            </button>
            <span className="mx-1 h-6 w-px bg-white/10 max-sm:hidden" aria-hidden />
            <button type="button" className={btn} onClick={() => setPlaying((p) => !p)} aria-pressed={playing} aria-label={playing ? "Avto-o'tishni to'xtatish (P)" : "Avto-o'tish (P)"} title="Avto-o'tish (P)">
              <Svg d={playing ? I.pause : I.play} />
            </button>
            <label className="sr-only" htmlFor="pres-interval">
              Avto-o&apos;tish oralig&apos;i
            </label>
            <select id="pres-interval" value={interval} onChange={(e) => setIntervalSec(Number(e.target.value))} className="h-8 rounded-full border border-white/10 bg-transparent px-2 max-sm:hidden text-[14px] tabular-nums text-[var(--p-t2)]">
              {INTERVALS.map((s) => (
                <option key={s} value={s} className="bg-[#111827]">
                  {s} s
                </option>
              ))}
            </select>
            <button type="button" className={btn} onClick={() => void toggleFullscreen()} aria-label={fs ? "To'liq ekrandan chiqish (F)" : "To'liq ekran (F)"} title="To'liq ekran (F)">
              <Svg d={fs ? I.exit : I.full} />
            </button>
            <button type="button" className={cx(btn, "max-sm:hidden")} onClick={() => setGrid(true)} aria-label="Slaydlar to'ri (G)" title="Slaydlar (G)">
              <Svg d={I.grid} />
            </button>
            <button type="button" className={btn} onClick={() => setDrawer(true)} aria-label="Filtrlar va eksport" aria-expanded={drawer} title="Filtrlar va eksport">
              <Svg d={I.gear} />
            </button>
            <span className="mx-1 h-6 w-px bg-white/10 max-sm:hidden" aria-hidden />
            <button type="button" className={cx(btn, "sm:px-4")} onClick={() => switchMode("report")} aria-label="Hisobot rejimi" title="Hisobot">
              <Svg d={I.report} size={18} />
              <span className="max-sm:hidden">Hisobot</span>
            </button>
          </nav>

          {grid ? (
            <div role="dialog" aria-modal="true" aria-label="Slaydlar" className="pres-noprint absolute inset-0 z-40 overflow-auto bg-[rgba(10,15,28,0.96)] p-10">
              <div className="mx-auto grid max-w-[1400px] grid-cols-4 gap-5">
                {slides.map((s, i) => (
                  <button
                    key={s.id}
                    type="button"
                    autoFocus={i === idx}
                    onClick={() => {
                      go(i);
                      setGrid(false);
                    }}
                    className={cx("flex aspect-video flex-col justify-between rounded-[20px] border p-5 text-left hover:border-[var(--p-accent)]", i === idx ? "border-[var(--p-accent)] bg-[var(--p-accent-soft)]" : "border-[var(--p-border)] bg-[var(--p-surface)]")}
                  >
                    <span className="text-[28px] font-bold tabular-nums text-[var(--p-t3)]">{String(i + 1).padStart(2, "0")}</span>
                    <span className="text-[18px] font-semibold text-[var(--p-t1)]">{s.title}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </main>
      ) : (
        <>
          <header className="pres-noprint sticky top-0 z-30 border-b border-[var(--p-border)] bg-[rgba(10,15,28,0.92)] backdrop-blur">
            <div className="mx-auto flex max-w-[1920px] flex-wrap items-center gap-2 px-4 py-2.5 md:px-8">
              <Link href={backHref} className={btn} aria-label="Orqaga" title="Orqaga">
                <Svg d={I.back} />
              </Link>
              <h1 className="mr-auto text-[16px] font-semibold text-[var(--p-t1)]">Taqdimot · hisobot</h1>
              <button type="button" className={cx(btn, "border border-[var(--p-border-strong)] px-4")} onClick={() => switchMode("slides")}>
                <Svg d={I.play} size={16} />
                Taqdimot
              </button>
              <button type="button" className={cx(btn, "px-3")} onClick={() => setDrawer(true)} aria-expanded={drawer}>
                <Svg d={I.gear} size={18} />
                Filtrlar
              </button>
              <a href={xlsx} download className={cx(btn, "px-3")}>
                <Svg d={I.download} size={16} />
                Excel
              </a>
              <a href={csv} download className={cx(btn, "px-3")}>
                CSV
              </a>
              <button type="button" className={cx(btn, "px-3")} onClick={() => window.print()}>
                PDF
              </button>
            </div>
          </header>
          <main ref={reportBox} className="pres-report mx-auto flex w-full max-w-[1920px] flex-col gap-8 px-4 py-6 md:px-8">
            <p className="pres-noprint text-[13px] text-[var(--p-t3)]">{meta}</p>
            {slides.map((s, i) => (
              <div key={s.id} className="flex flex-col gap-3">
                <div className="pres-wrap relative overflow-hidden rounded-[12px] border border-[var(--p-border)]" style={{ height: H * (reportScale ?? 0.5), opacity: reportScale === null ? 0 : 1 }}>
                  <section id={`slide-${s.id}`} aria-label={`${i + 1}. ${s.title}`} className="pres-slide absolute left-0 top-0 origin-top-left" style={{ transform: `scale(${reportScale ?? 0.5})` }}>
                    {s.content}
                  </section>
                </div>
                {s.tables.length ? (
                  <details className="pres-noprint rounded-[12px] border border-[var(--p-border)] bg-[var(--p-surface)] px-4 py-3">
                    <summary className="cursor-pointer text-[14px] font-medium text-[var(--p-t2)]">Jadval (ilova) — {s.title}</summary>
                    <div className="mt-3 flex flex-col gap-4">
                      {s.tables.map((t) => (
                        <DarkTable key={t.caption} t={t} />
                      ))}
                    </div>
                  </details>
                ) : null}
              </div>
            ))}
          </main>
        </>
      )}

      {drawer ? (
        <div className="pres-noprint fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Filtrlar va eksport">
          <button type="button" className="absolute inset-0 bg-black/40" aria-label="Yopish" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 right-0 flex w-[480px] max-w-full flex-col gap-6 overflow-auto border-l border-[var(--p-border)] bg-[var(--p-surface)] p-6 text-[var(--p-t1)]">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-semibold">Filtrlar va eksport</h2>
              <button type="button" className={btn} onClick={() => setDrawer(false)} aria-label="Yopish" autoFocus>
                <Svg d={I.close} />
              </button>
            </div>
            <div className="pres-filters">{filters}</div>
            <div className="flex flex-col gap-2 border-t border-[var(--p-border)] pt-5">
              <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[var(--p-t3)]">Eksport</p>
              <div className="flex flex-wrap gap-2">
                <a href={xlsx} download className={cx(btn, "border border-[var(--p-border-strong)] px-4")}>
                  <Svg d={I.download} size={16} />
                  Excel (.xlsx)
                </a>
                <a href={csv} download className={cx(btn, "border border-[var(--p-border-strong)] px-4")}>
                  CSV
                </a>
                <button
                  type="button"
                  className={cx(btn, "border border-[var(--p-border-strong)] px-4")}
                  onClick={() => {
                    setDrawer(false);
                    window.setTimeout(() => window.print(), 50);
                  }}
                >
                  PDF / Chop etish
                </button>
              </div>
            </div>
            <p className="mt-auto text-[13px] leading-snug text-[var(--p-t3)]">{meta}</p>
            <p className="text-[12px] text-[var(--p-t3)]">← → · Space · 1–9 · F · P · G · Esc</p>
          </aside>
        </div>
      ) : null}

      {/* Chop etish: ilova jadvallari PDF oxirida */}
      <div className="pres-appendix" aria-hidden>
        {allTables.map(({ slide, t }) => (
          <div key={`${slide}-${t.caption}`} className="pres-appendix-item">
            <DarkTable t={{ ...t, caption: `${slide} · ${t.caption}` }} />
          </div>
        ))}
      </div>
    </div>
  );
}
