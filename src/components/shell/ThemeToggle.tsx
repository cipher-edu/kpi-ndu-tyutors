"use client";

import { useEffect, useState } from "react";
import { IconButton } from "@/components/ui/Button";
import { applyTheme, type Theme } from "./preferences";

/** Yorug' ↔ qorong'i (DESIGN §1.9). Server `data-theme` ni cookie'dan qo'ygan — mount'da DOM'dan o'qiladi. */
export function ThemeToggle({ initial, labels }: { initial: Theme; labels: { dark: string; light: string } }) {
  const [theme, setTheme] = useState<Theme>(initial);
  useEffect(() => {
    setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
  }, []);
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <IconButton
      icon={theme === "dark" ? "sun" : "moon"}
      label={next === "dark" ? labels.dark : labels.light}
      onClick={() => {
        applyTheme(next);
        setTheme(next);
      }}
    />
  );
}
