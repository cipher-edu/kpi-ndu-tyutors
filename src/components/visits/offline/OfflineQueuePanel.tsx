"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, formatDateTime } from "@/components/ui";
import { createVisitAction } from "@/app/(app)/visits/new/actions";
import { isExpired, listQueue, QUEUE_EVENT, removeItem, syncQueue, type QueueItem } from "./queue.client";

/**
 * D-126 · Internetsiz tashrif navbati holati: "n ta yuborilmagan", har yozuv — talaba, qurilmada saqlangan vaqt, holat,
 * xato sababi, "Qayta urinish" va (tasdiq bilan) "O'chirish". Navbat bo'sh bo'lsa — hech narsa chizilmaydi.
 */
export function OfflineQueuePanel({ userId }: { userId: string }) {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const router = useRouter();

  const load = useCallback(async () => setItems(await listQueue(userId)), [userId]);
  useEffect(() => {
    void load();
    setOnline(navigator.onLine);
    const on = () => {
      setOnline(navigator.onLine);
      void load();
    };
    window.addEventListener(QUEUE_EVENT, on);
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener(QUEUE_EVENT, on);
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, [load]);

  if (!items.length) return null;

  async function retry(id?: string) {
    setBusy(id ?? "all");
    try {
      const r = await syncQueue(userId, createVisitAction, id ? { only: id } : {});
      if (r.sent) router.refresh();
    } finally {
      setBusy(null);
      void load();
    }
  }

  const failed = items.filter((x) => x.status === "error").length;
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-warning-line bg-warning-soft p-3" data-testid="offline-queue" aria-label="Internetsiz navbat">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-fg" data-testid="offline-queue-count">
          {items.length} ta tashrif yuborilmagan
        </span>
        {failed ? <Badge tone="danger" size="sm">{failed} ta xato</Badge> : null}
        <Badge tone={online ? "success" : "neutral"} size="sm">
          {online ? "Internet bor" : "Internet yo'q"}
        </Badge>
        <span className="ml-auto">
          <Button size="sm" variant="primary" iconLeft="refresh" loading={busy === "all"} disabled={!!busy || !online} onClick={() => void retry()}>
            Hozir yuborish
          </Button>
        </span>
      </div>
      <p className="m-0 text-xs text-muted">Internet qaytganda avtomatik yuboriladi (qurilmada saqlangandan keyin 72 soat ichida). Internetsiz yozilgan tashrif avtomatik qabul qilinmaydi — tekshiruvchi ko&apos;rib chiqadi.</p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {items.map((it) => {
          const expired = isExpired(it);
          const photos = it.files.filter((f) => f.kind === "photo").length;
          return (
            <li key={it.id} className="rounded-control border border-line bg-surface p-2 text-sm" data-testid="offline-queue-item" data-status={it.status}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium text-fg" title={it.label}>{it.label}</span>
                <span className="te-num text-xs text-muted">{formatDateTime(it.recordedAt)}</span>
                <Badge tone={it.status === "error" ? "danger" : it.status === "sending" ? "info" : "neutral"} size="sm">
                  {it.status === "error" ? "Xato" : it.status === "sending" ? "Yuborilmoqda" : it.visitId ? "Fayllar kutilmoqda" : "Navbatda"}
                </Badge>
                {expired ? <Badge tone="danger" size="sm">72 soat o&apos;tdi</Badge> : null}
              </div>
              <div className="mt-1 text-xs text-muted">
                {photos} ta surat{it.attempts ? ` · ${it.attempts} marta urinildi` : ""}
              </div>
              {it.lastError ? (
                <p className="m-0 mt-1 text-xs text-danger-fg" role="status" data-testid="offline-queue-error">
                  {it.lastError}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="soft" iconLeft="refresh" loading={busy === it.id} disabled={!!busy || !online} onClick={() => void retry(it.id)}>
                  Qayta urinish
                </Button>
                {confirmDel === it.id ? (
                  <>
                    <Button size="sm" variant="danger" iconLeft="trash" onClick={() => void removeItem(it.id).then(() => setConfirmDel(null))}>
                      Ha, o&apos;chirish
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDel(null)}>
                      Bekor
                    </Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" iconLeft="trash" disabled={!!busy} onClick={() => setConfirmDel(it.id)}>
                    O&apos;chirish
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!online ? <Alert tone="info">Internet yo&apos;q — yozuvlar qurilmada saqlangan.</Alert> : null}
    </section>
  );
}
