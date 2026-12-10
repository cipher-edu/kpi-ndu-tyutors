"use client";

import { useEffect } from "react";
import { applyTheme, isTheme, THEME_STORAGE_KEY } from "./preferences";

/**
 * Cookie `te_theme` yo'q bo'lgandagina (birinchi tashrif) root layout qo'yadi: localStorage → `prefers-color-scheme`.
 * Inline skript o'rniga effekt — CSP nonce (B2, Sprint 3) tayyor bo'lgach inline skriptga almashtiriladi (F1.md ochiq masala).
 */
export function ThemeSync() {
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(THEME_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    const theme = isTheme(stored) ? stored : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    applyTheme(theme);
  }, []);
  return null;
}
