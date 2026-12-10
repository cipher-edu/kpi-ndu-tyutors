"use client";

import { createContext, useContext } from "react";
import { uiStringsFor, uiStringsUz, type Locale, type UiStrings } from "./strings";

const Ctx = createContext<{ locale: Locale; t: UiStrings }>({ locale: "uz", t: uiStringsUz });

/** Root layout'da bir marta (cookie `te_lang` → locale). */
export function UiStringsProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <Ctx.Provider value={{ locale, t: uiStringsFor(locale) }}>{children}</Ctx.Provider>;
}

export function useUiStrings(): UiStrings {
  return useContext(Ctx).t;
}

export function useLocale(): Locale {
  return useContext(Ctx).locale;
}
