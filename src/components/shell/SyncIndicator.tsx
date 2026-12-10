"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icons";
import type { ShellStrings } from "./strings";
import { syncIndicator, type ShellSync, type ShellSyncTone, type SyncSummaryLike } from "./sync-indicator";

/*
 * Topbar "Oxirgi sinxron: HH:MM" (BRIEF "FAQAT REAL MA'LUMOT", D-62d). Boshlang'ich qiymat — server (`getShellData`),
 * keyin `GET /api/v1/sync/status` (lokal DB, HEMIS chaqirilmaydi) har 2 daqiqada / sinxron ketayotganda har 15 s,
 * faqat tab ko'rinib tursa. Bosilganda `/settings/sync` (faqat `sync.run` bo'lsa — aks holda oddiy matn).
 */

const DOT: Record<ShellSyncTone, string> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
  neutral: "bg-neutral-fg",
};

export function syncTitle(sync: ShellSync | null, s: ShellStrings): string {
  if (!sync) return s.sync.unknown;
  const lines = [s.sync.state[sync.state]];
  if (sync.fullTime) lines.push(s.lastSync(sync.fullTime));
  if (sync.total) lines.push(s.sync.resources(sync.synced, sync.total));
  if (sync.failed.length) lines.push(`${s.sync.failed}: ${sync.failed.join(", ")}`);
  if (sync.stale.length) lines.push(`${s.sync.stale}: ${sync.stale.join(", ")}`);
  if (sync.missing.length) lines.push(`${s.sync.missing}: ${sync.missing.join(", ")}`);
  return lines.join("\n");
}

export function SyncIndicator({ initial, s }: { initial: ShellSync | null; s: ShellStrings }) {
  const [sync, setSync] = useState(initial);
  const canOpen = !!initial?.href;
  const running = sync?.state === "running";

  // Server qayta render qilsa (router.refresh) — yangi boshlang'ich qiymat
  const [prev, setPrev] = useState(initial);
  if (prev !== initial) {
    setPrev(initial);
    setSync(initial);
  }

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/v1/sync/status", { credentials: "same-origin", headers: { Accept: "application/json" }, cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as { data?: SyncSummaryLike };
        if (alive && body.data && Array.isArray(body.data.resources)) setSync(syncIndicator(body.data, { canOpen }));
      } catch {
        /* tarmoq xatosi — oxirgi ma'lum holat qoladi */
      }
    };
    const id = window.setInterval(load, running ? 15_000 : 120_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      alive = false;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", load);
    };
  }, [canOpen, running]);

  const title = syncTitle(sync, s);
  const text = !sync ? s.sync.unknown : running ? s.sync.running : sync.time ? s.sync.short(sync.time) : s.sync.never;
  const content = (
    <>
      {running ? (
        <Icon name="refresh" size={12} className="shrink-0 animate-spin text-info" />
      ) : (
        <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[sync?.tone ?? "neutral"])} />
      )}
      <span className="te-num hidden truncate md:inline">{text}</span>
      <span className="te-sr-only md:hidden">{text}</span>
      <span className="te-sr-only">. {sync ? s.sync.state[sync.state] : ""}</span>
    </>
  );
  const cls = "inline-flex h-[var(--te-h-sm)] max-w-[16rem] items-center gap-2 rounded-full border border-line px-2.5 text-xs text-muted";

  return canOpen && sync?.href ? (
    <Link href={sync.href} title={`${title}\n${s.sync.open}`} className={cn(cls, "hover:bg-hover hover:text-fg")} data-sync-state={sync.state}>
      {content}
    </Link>
  ) : (
    <span role="status" title={title} className={cls} data-sync-state={sync?.state ?? "unknown"}>
      {content}
    </span>
  );
}
