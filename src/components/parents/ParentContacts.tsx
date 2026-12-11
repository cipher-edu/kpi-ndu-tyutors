"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Badge, Button, FieldRow, Input, Select, Textarea, formatDate, formatNumber, useToast } from "@/components/ui";
import { kindLabel, PARENT_KIND_OPTIONS, PARENT_WITH_OPTIONS, withLabel } from "./labels";

/*
 * D-126 · Ota-ona bilan aloqa jurnali (talaba kartasi — `studentId`, tyutor sahifasi — `tutorId`). Ma'lumot API'dan
 * (`/api/v1/parents/contacts`); telefon ro'yxatda hech qachon kelmaydi — "Ko'rsatish" (read_sensitive + audit).
 * Yozish — faqat talabaga biriktirilgan tyutor; o'chirish — muallif, 7 kun ichida.
 */

type Item = {
  id: string;
  studentId: string;
  studentName: string;
  tutorName: string;
  kind: string;
  contactedOn: string;
  contactWith: string;
  topic: string;
  result: string | null;
  nextStep: string | null;
  hasPhone: boolean;
  canViewPhone: boolean;
  canEdit: boolean;
};
type Data = { items: Item[]; canCreate?: boolean; byKind?: Record<string, number> };

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

async function api<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; message: string; fields?: Record<string, string> }> {
  try {
    const r = await fetch(url, { cache: "no-store", ...init, headers: { accept: "application/json", ...(init?.body ? { "content-type": "application/json" } : {}), ...init?.headers } });
    if (r.status === 204) return { ok: true, data: null as T };
    const body = (await r.json().catch(() => null)) as { data?: T; error?: { message?: string; fields?: Record<string, string> } } | null;
    if (!r.ok) return { ok: false, message: body?.error?.message ?? `Xato (HTTP ${r.status})`, fields: body?.error?.fields };
    return { ok: true, data: body?.data as T };
  } catch {
    return { ok: false, message: "Internet aloqasi yo'q" };
  }
}

function PhoneReveal({ id }: { id: string }) {
  const [s, set] = useState<{ k: "idle" | "loading" | "shown" | "error"; v?: string | null; m?: string }>({ k: "idle" });
  if (s.k === "shown") return <span className="te-num text-fg" data-testid="parent-phone">{s.v ?? "—"}</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="te-num text-muted">+998 •• ••• •• ••</span>
      <button
        type="button"
        className="text-xs font-medium text-link hover:underline"
        disabled={s.k === "loading"}
        onClick={async () => {
          set({ k: "loading" });
          const r = await api<{ phone: string | null }>(`/api/v1/parents/contacts/${id}/phone`);
          set(r.ok ? { k: "shown", v: r.data.phone } : { k: "error", m: r.message });
        }}
      >
        Ko&apos;rsatish
      </button>
      {s.k === "error" ? <span className="text-xs text-danger-fg">{s.m}</span> : null}
    </span>
  );
}

export function ParentContacts({ studentId, tutorId, from, to }: { studentId?: string; tutorId?: string; from?: string; to?: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formErr, setFormErr] = useState<string | null>(null);
  const [delId, setDelId] = useState<string | null>(null);
  const toast = useToast();

  const url = studentId
    ? `/api/v1/parents/contacts?student=${encodeURIComponent(studentId)}`
    : `/api/v1/parents/contacts?tutor=${encodeURIComponent(tutorId ?? "")}${from && to ? `&from=${from}&to=${to}` : ""}`;
  const load = useCallback(async () => {
    const r = await api<Data>(url);
    if (r.ok) {
      setData(r.data);
      setErr(null);
    } else setErr(r.message);
  }, [url]);
  useEffect(() => {
    void load();
  }, [load]);

  async function submit(form: HTMLFormElement) {
    const fd = new FormData(form);
    const body = {
      studentId,
      kind: String(fd.get("kind") ?? ""),
      contactedOn: String(fd.get("contactedOn") ?? ""),
      contactWith: String(fd.get("contactWith") ?? ""),
      topic: String(fd.get("topic") ?? ""),
      result: String(fd.get("result") ?? ""),
      nextStep: String(fd.get("nextStep") ?? ""),
      phone: String(fd.get("phone") ?? ""),
    };
    setBusy(true);
    const r = await api<Item>("/api/v1/parents/contacts", { method: "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) {
      setFields(r.fields ?? {});
      setFormErr(r.message);
      return;
    }
    setFields({});
    setFormErr(null);
    setOpen(false);
    toast.success("Aloqa yozuvi saqlandi");
    void load();
  }

  const items = data?.items ?? [];
  return (
    <div className="flex flex-col gap-3" data-testid="parent-contacts">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted" data-testid="parent-contacts-count">
          {data ? `${formatNumber(items.length)} ta yozuv` : "Yuklanmoqda…"}
        </span>
        {data?.byKind
          ? Object.entries(data.byKind).map(([k, n]) => (
              <Badge key={k} tone="neutral" size="sm">
                {kindLabel(k)}: {n}
              </Badge>
            ))
          : null}
        {data?.canCreate && !open ? (
          <span className="ml-auto">
            <Button size="sm" variant="primary" iconLeft="plus" onClick={() => setOpen(true)}>
              Aloqa qo&apos;shish
            </Button>
          </span>
        ) : null}
      </div>
      {err ? <Alert tone="danger">{err}</Alert> : null}
      {open ? (
        <form
          className="flex flex-col gap-3 rounded-lg border border-line p-3"
          aria-label="Ota-ona bilan aloqa"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void submit(e.currentTarget);
          }}
        >
          {formErr ? <Alert tone="danger">{formErr}</Alert> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <FieldRow id="pc-kind" label="Turi" required error={fields.kind}>
              {(p) => <Select {...p} name="kind" options={[...PARENT_KIND_OPTIONS]} defaultValue="call" />}
            </FieldRow>
            <FieldRow id="pc-date" label="Sana" required error={fields.contactedOn}>
              {(p) => <Input {...p} type="date" name="contactedOn" defaultValue={today()} max={today()} />}
            </FieldRow>
            <FieldRow id="pc-with" label="Kim bilan" required error={fields.contactWith}>
              {(p) => <Select {...p} name="contactWith" options={[...PARENT_WITH_OPTIONS]} defaultValue="mother" />}
            </FieldRow>
          </div>
          <FieldRow id="pc-topic" label="Mavzu" required error={fields.topic}>
            {(p) => <Input {...p} name="topic" maxLength={300} placeholder="Masalan: davomat, o'zlashtirish" />}
          </FieldRow>
          <FieldRow id="pc-result" label="Natija" optional error={fields.result}>
            {(p) => <Textarea {...p} name="result" rows={2} maxLength={1000} />}
          </FieldRow>
          <div className="grid gap-3 sm:grid-cols-2">
            <FieldRow id="pc-next" label="Keyingi qadam" optional error={fields.nextStep}>
              {(p) => <Input {...p} name="nextStep" maxLength={500} />}
            </FieldRow>
            <FieldRow id="pc-phone" label="Telefon (aloqa qilingan)" optional error={fields.phone} hint="Shifrlangan saqlanadi; ko'rish jurnalga yoziladi">
              {(p) => <Input {...p} name="phone" type="tel" inputMode="tel" maxLength={20} placeholder="+998…" />}
            </FieldRow>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" iconLeft="check" loading={busy}>
              Saqlash
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Bekor qilish
            </Button>
          </div>
        </form>
      ) : null}
      {data && !items.length ? <p className="m-0 text-sm text-subtle">Hali yozuv yo&apos;q.</p> : null}
      {items.length ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {items.map((it) => (
            <li key={it.id} className="rounded-lg border border-line p-3 text-sm" data-testid="parent-contact">
              <div className="flex flex-wrap items-center gap-2">
                <span className="te-num font-medium text-fg">{formatDate(it.contactedOn)}</span>
                <Badge tone="info" size="sm">
                  {kindLabel(it.kind)}
                </Badge>
                <span className="text-muted">{withLabel(it.contactWith)} bilan</span>
                <span className="text-xs text-subtle">{studentId ? it.tutorName : it.studentName}</span>
              </div>
              <p className="m-0 mt-1 font-medium text-fg">{it.topic}</p>
              {it.result ? <p className="m-0 mt-1 text-fg">Natija: {it.result}</p> : null}
              {it.nextStep ? <p className="m-0 mt-1 text-muted">Keyingi qadam: {it.nextStep}</p> : null}
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                {it.hasPhone ? it.canViewPhone ? <PhoneReveal id={it.id} /> : <span className="text-subtle">Telefon: •••• (ruxsat yo&apos;q)</span> : null}
                {it.canEdit ? (
                  delId === it.id ? (
                    <span className="inline-flex gap-2">
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={async () => {
                          const r = await api(`/api/v1/parents/contacts/${it.id}`, { method: "DELETE" });
                          setDelId(null);
                          if (r.ok) {
                            toast.success("Yozuv savatga o'tkazildi");
                            void load();
                          } else toast.error(r.message);
                        }}
                      >
                        Ha, o&apos;chirish
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setDelId(null)}>
                        Bekor
                      </Button>
                    </span>
                  ) : (
                    <button type="button" className="text-danger-fg hover:underline" onClick={() => setDelId(it.id)}>
                      O&apos;chirish
                    </button>
                  )
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
