"use client";

import { useState } from "react";
import { Alert, Button, Modal, cn, useToast } from "@/components/ui";
import { settingsApi } from "./api.client";
import type { FeatureFlagKey } from "./types";

/**
 * Funksiya kaliti switch'i (UX §4.11.1): o'zgarish darhol (optimistik) → xato bo'lsa qaytariladi + toast; 409 → "boshqa admin o'zgartirgan".
 * Ta'sirli kalitni o'chirish (`danger`) — tasdiq modali. `role="switch"` + `aria-checked`, ko'rinadigan "Yoqilgan/O'chirilgan" matni.
 */
export function FeatureSwitch({
  flagKey,
  label,
  initial,
  version: initialVersion,
  danger,
  disabled,
  describedBy,
}: {
  flagKey: FeatureFlagKey;
  label: string;
  initial: boolean;
  version: number;
  danger?: string;
  disabled?: boolean;
  describedBy?: string;
}) {
  const [on, setOn] = useState(initial);
  const [version, setVersion] = useState(initialVersion);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const toast = useToast();

  async function apply(next: boolean) {
    setConfirm(false);
    setOn(next);
    setBusy(true);
    const res = await settingsApi.setFlag(flagKey, next, version);
    setBusy(false);
    if (res.ok) {
      setVersion(res.data.version);
      toast.success(`${label}: ${next ? "yoqildi" : "o'chirildi"}`);
      return;
    }
    setOn(!next);
    toast.toast({
      tone: "danger",
      title: res.status === 409 ? "Boshqa foydalanuvchi o'zgartirgan — sahifani yangilang" : "O'zgarish saqlanmadi",
      description: res.requestId ? `${res.message} (ID: ${res.requestId})` : res.message,
    });
  }

  function onClick() {
    if (danger && on) setConfirm(true);
    else void apply(!on);
  }

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        aria-describedby={describedBy}
        aria-busy={busy || undefined}
        disabled={disabled || busy}
        onClick={onClick}
        className={cn(
          "group inline-flex shrink-0 items-center gap-2 rounded-full text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60",
          on ? "text-success-fg" : "text-muted",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "relative inline-flex h-6 w-11 items-center rounded-full border transition-colors motion-reduce:transition-none",
            on ? "border-primary bg-primary" : "border-line-strong bg-sunken",
          )}
        >
          <span className={cn("inline-block size-4.5 rounded-full bg-surface shadow-sm transition-transform motion-reduce:transition-none", on ? "translate-x-5.5" : "translate-x-0.5")} />
        </span>
        <span className="w-16 text-left">{on ? "Yoqilgan" : "O'chirilgan"}</span>
      </button>
      {danger ? (
        <Modal
          open={confirm}
          onClose={() => setConfirm(false)}
          size="sm"
          title={`${label} o'chirilsinmi?`}
          footer={
            <>
              <Button onClick={() => setConfirm(false)} data-autofocus>
                Bekor qilish
              </Button>
              <Button variant="danger" onClick={() => void apply(false)}>
                O&apos;chirish
              </Button>
            </>
          }
        >
          <Alert tone="warning">{danger}</Alert>
        </Modal>
      ) : null}
    </>
  );
}
