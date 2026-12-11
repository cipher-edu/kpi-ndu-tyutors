"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Modal, useToast, type ButtonSize } from "@/components/ui";
import { settingsApi } from "./api.client";
import { SYNC_STARTED_EVENT } from "./SyncAutoRefresh";

/** Toshkent soati 00:00–06:00 oralig'idami (D-74 FULL_WINDOW: to'liq sinxron faqat tunda tavsiya). */
function isNightWindow(d = new Date()): boolean {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tashkent", hour: "2-digit", hourCycle: "h23" }).format(d));
  return h >= 0 && h < 6;
}

export type RunSyncButtonProps = {
  /** `SYNC_RESOURCES` kaliti yoki `"all"` (§10.2 zanjiri). */
  resource: string;
  label: string;
  /** Kursorli resurs (students, student_status, …) yoki `all` — rejim tanlanadi; qolganlari server tomonida doim to'liq. */
  modeSelectable: boolean;
  /** Tugma o'chiq sababi (boshqa run ketmoqda, circuit ochiq, integratsiya o'chiq). */
  disabledReason?: string | null;
  /** Oxirgi run asosida taxminiy yuk matni ("oxirgi run: 86 sahifa · 3 daq 10 s"). Real ma'lumot bo'lmasa — null. */
  estimate?: string | null;
  limitRps: number;
  size?: ButtonSize;
  primary?: boolean;
  children?: React.ReactNode;
};

/**
 * "Hozir sinxronlash" (docs/pages §7.4): tasdiqlash dialogi → `POST /api/v1/sync/run` → 202; busy holati; 409 `SYNC_BUSY` → ogohlantirish.
 * Muvaffaqiyatdan keyin `SYNC_STARTED_EVENT` → sahifa 4 s polling bilan progressni ko'rsatadi. Brauzer HEMIS'ga so'rov yubormaydi.
 */
export function RunSyncButton({ resource, label, modeSelectable, disabledReason, estimate, limitRps, size = "xs", primary, children }: RunSyncButtonProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"incremental" | "full">("incremental");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const router = useRouter();
  const effectiveMode = modeSelectable ? mode : "full";
  const daytimeFull = effectiveMode === "full" && !isNightWindow();

  async function run() {
    setBusy(true);
    const res = await settingsApi.runSync(resource, effectiveMode);
    setBusy(false);
    setOpen(false);
    if (!res.ok) {
      const conflict = res.status === 409;
      toast.toast({
        tone: conflict ? "warning" : "danger",
        title: conflict ? "Boshqa sinxron allaqachon ketmoqda" : res.status === 403 ? "Ruxsat yo'q yoki HEMIS integratsiyasi o'chirilgan" : "Sinxron boshlanmadi",
        description: res.message,
      });
      if (conflict) window.dispatchEvent(new Event(SYNC_STARTED_EVENT));
      router.refresh();
      return;
    }
    toast.success(`${label}: sinxron boshlandi`);
    window.dispatchEvent(new Event(SYNC_STARTED_EVENT));
    router.refresh();
  }

  return (
    <>
      <Button
        size={size}
        variant={primary ? "primary" : undefined}
        iconLeft="refresh"
        disabled={!!disabledReason}
        loading={busy}
        title={disabledReason ?? undefined}
        aria-label={children ? undefined : `${label}: hozir sinxronlash`}
        onClick={() => setOpen(true)}
      >
        {children ?? "Sinxronlash"}
      </Button>
      <Modal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        size="sm"
        title={`${label} — hozir sinxronlash`}
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={busy} data-autofocus>
              Bekor qilish
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void run()}>
              {daytimeFull ? "Baribir boshlash" : "Boshlash"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm">
          <p className="m-0 text-muted">
            Ma&apos;lumot HEMIS&apos;dan yagona limitator orqali (≤ {limitRps} so&apos;rov/s) yuklanadi. Bir vaqtda faqat bitta sinxron ishlaydi; jarayonni shu sahifada
            kuzatishingiz mumkin.
          </p>
          {modeSelectable ? (
            <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
              <legend className="mb-1 text-xs font-medium text-muted">Rejim</legend>
              <label className="inline-flex items-center gap-2">
                <input type="radio" name={`sync-mode-${resource}`} checked={mode === "incremental"} onChange={() => setMode("incremental")} />
                Inkremental — faqat oxirgi sinxrondan beri o&apos;zgarganlar
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="radio" name={`sync-mode-${resource}`} checked={mode === "full"} onChange={() => setMode("full")} />
                To&apos;liq — barcha yozuvlar qayta olinadi
              </label>
            </fieldset>
          ) : (
            <p className="m-0 text-xs text-muted">Bu resurs faqat to&apos;liq rejimda yangilanadi.</p>
          )}
          {estimate ? <p className="m-0 text-xs text-muted">Taxminiy yuk — {estimate}.</p> : null}
          {daytimeFull ? (
            <Alert tone="warning" role="status">
              To&apos;liq sinxron tunda (00:00–06:00) tavsiya etiladi. Kunduzi so&apos;rovlar limitator orqali sekin ketadi va 429 bo&apos;lsa barcha HEMIS chaqiruvlari kamida
              60 s to&apos;xtaydi.
            </Alert>
          ) : null}
        </div>
      </Modal>
    </>
  );
}
