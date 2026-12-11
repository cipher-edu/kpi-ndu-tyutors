"use client";

import { useEffect, useRef, useState } from "react";
import { formatAs, type NumFormat } from "./theme";

const easeOutQuint = (k: number) => 1 - Math.pow(1 - k, 5);

/**
 * Raqam count-up (§6: 800 ms, easeOutQuint): slayd ko'rinadigan bo'lganda (har kirishda 1 marta). `prefers-reduced-motion` va chop etishda —
 * darhol yakuniy qiymat; server HTML'da ham yakuniy qiymat (JS'siz/print to'g'ri).
 */
export function CountUp({ value, format, className }: { value: number | null; format: NumFormat; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState<number | null>(value);
  useEffect(() => {
    const el = ref.current;
    if (!el || value === null || !Number.isFinite(value)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || window.matchMedia("print").matches) return;
    let raf = 0;
    let wasVisible = false;
    const run = () => {
      const t0 = performance.now();
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / 800);
        setShown(k >= 1 ? value : value * easeOutQuint(k));
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    const io = new IntersectionObserver((ents) => {
      for (const en of ents) {
        if (en.isIntersecting && !wasVisible) {
          cancelAnimationFrame(raf);
          run();
        }
        wasVisible = en.isIntersecting;
      }
    });
    io.observe(el);
    const onBefore = () => {
      cancelAnimationFrame(raf);
      setShown(value);
    };
    window.addEventListener("beforeprint", onBefore);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener("beforeprint", onBefore);
    };
  }, [value]);
  return (
    <span ref={ref} className={className}>
      {formatAs(format, shown === null ? null : format === "int" ? Math.round(shown) : shown)}
    </span>
  );
}
