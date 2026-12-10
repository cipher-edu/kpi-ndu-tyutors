"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, FieldRow, Input, Modal, useToast } from "@/components/ui";
import { settingsApi } from "./api.client";
import type { IntegrationKey } from "./types";

/**
 * Kalitni yangilash (UX §4.11.2, faqat superadmin). Qiymat FAQAT yoziladi:
 *  - `type=password`, autocomplete/spellcheck o'chiq; ko'rsatish/nusxalash tugmasi yo'q;
 *  - qiymat React state'da emas — uncontrolled input, yuborilgach va modal yopilganda darhol tozalanadi;
 *  - javobda faqat `hint` (oxirgi 4 belgi) keladi; sahifa server tomondan yangilanadi.
 */
export function SecretUpdateButton({ integrationKey, title, label = "Yangi qiymat" }: { integrationKey: IntegrationKey; title: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const router = useRouter();
  const fieldId = `secret-${integrationKey}`;

  const clear = () => {
    if (inputRef.current) inputRef.current.value = "";
  };
  const close = () => {
    clear();
    setError(null);
    setOpen(false);
  };

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = inputRef.current?.value.trim() ?? "";
    clear();
    if (value.length < 8) {
      setError("Qiymat juda qisqa (kamida 8 belgi).");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await settingsApi.putSecret(integrationKey, value);
    setBusy(false);
    if (!res.ok) {
      setError(res.status === 401 || res.code === "INVALID_CREDENTIALS" ? "Kalit noto'g'ri (401)." : res.message);
      return;
    }
    setOpen(false);
    toast.success("Kalit saqlandi", res.data.status === "ok" ? "Ulanish tekshirildi: OK" : undefined);
    router.refresh();
  }

  return (
    <>
      <Button size="sm" iconLeft="refresh" onClick={() => setOpen(true)}>
        Yangilash
      </Button>
      <Modal
        open={open}
        onClose={close}
        size="sm"
        title={title}
        description="Saqlangandan keyin qiymat qayta ko'rsatilmaydi — faqat oxirgi 4 belgisi."
        footer={
          <>
            <Button onClick={close} disabled={busy}>
              Bekor qilish
            </Button>
            <Button type="submit" form={`${fieldId}-form`} variant="primary" loading={busy}>
              Saqlash va tekshirish
            </Button>
          </>
        }
      >
        <form id={`${fieldId}-form`} onSubmit={submit} className="flex flex-col gap-3" autoComplete="off">
          <FieldRow id={fieldId} label={label} required error={error ?? undefined}>
            {(p) => (
              <Input
                {...p}
                ref={inputRef}
                type="password"
                name={`${integrationKey}-new-secret`}
                autoComplete="new-password"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                data-autofocus
                data-1p-ignore
                data-lpignore="true"
              />
            )}
          </FieldRow>
          <Alert tone="info">DB&apos;ga yozilgan qiymat env&apos;dagidan ustun bo&apos;ladi. Kalit shifrlangan holda saqlanadi va audit jurnaliga yoziladi (qiymatsiz).</Alert>
        </form>
      </Modal>
    </>
  );
}
