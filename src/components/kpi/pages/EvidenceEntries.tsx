"use client";

import { useRef, useState, type DragEvent } from "react";
import { Badge, Button, Input, Textarea, cn, formatDate, formatFileSize } from "@/components/ui";
import type { EvidenceEntryDto, EvidenceItemDto } from "@/server/kpi/submissions";
import {
  checkEntryInput,
  checkFile,
  ENTRY_NOTE_MAX,
  ENTRY_TITLE_MAX,
  ENTRY_TITLE_MIN,
  DEFAULT_FILE_LIMITS,
  entriesOverLimitText,
  EVIDENCE_ACCEPT,
  EVIDENCE_TYPES_TEXT,
  FILE_TITLE_MAX,
  formatMb,
  type EvidenceFileLimits,
} from "@/server/kpi/evidence-rules";
import { compressImage } from "./compressImage";

/*
 * D-129 · Dalil yozuvlari (tyutor): "Yozuv qo'shish" → karta (sarlavha*, sana, izoh), fayllar (tanlash yoki sudrab tashlash, 1–5 ta,
 * har biri ≤ 2 MB, ixtiyoriy fayl sarlavhasi — standart asl nom), yuklash jarayoni, o'chirish; yozuvni tahrirlash/o'chirish —
 * faqat qoralama/qaytarilgan dalilda. Katta rasm — klientda JPEG'ga siqish taklifi; katta PDF/DOCX — aniq xato. Server bir xil qoidalar bilan tekshiradi.
 */

type ApiErr = { error?: { message?: string; fields?: Record<string, string> }; data?: { duplicate?: boolean; id?: string } } | null;
type Msg = { tone: "danger" | "warning" | "success"; text: string } | null;

async function api(url: string, method: string, body?: unknown): Promise<{ ok: boolean; status: number; data: ApiErr }> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? { "x-requested-with": "fetch" } : { "content-type": "application/json", "x-requested-with": "fetch" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as ApiErr;
  return { ok: res.ok, status: res.status, data };
}

function errText(d: ApiErr, fallback: string): string {
  const f = d?.error?.fields ? Object.values(d.error.fields).filter(Boolean) : [];
  return [d?.error?.message ?? fallback, ...f.filter((x) => x !== d?.error?.message)].join(" · ");
}

/** XHR — yuklash jarayoni (`upload.onprogress`) uchun. */
function uploadXhr(url: string, fd: FormData, onProgress: (p: number) => void): Promise<{ ok: boolean; status: number; body: ApiErr }> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.setRequestHeader("x-requested-with", "fetch");
    x.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    x.onload = () => {
      let body: ApiErr = null;
      try {
        body = JSON.parse(x.responseText);
      } catch {
        body = null;
      }
      resolve({ ok: x.status >= 200 && x.status < 300, status: x.status, body });
    };
    x.onerror = () => resolve({ ok: false, status: 0, body: { error: { message: "Internet aloqasi yo'q. Fayl yuklanmadi." } } });
    x.send(fd);
  });
}

type Pending = { key: string; file: File; title: string; state: "ready" | "too_large" | "bad" | "uploading" | "error"; progress: number; error: string | null; compressible: boolean };

let seq = 0;

function toPending(file: File, maxBytes: number): Pending {
  const c = checkFile({ name: file.name, size: file.size, type: file.type }, maxBytes);
  return {
    key: `p${++seq}`,
    file,
    title: file.name.slice(0, FILE_TITLE_MAX),
    state: c.ok ? "ready" : c.code === "too_large" ? "too_large" : "bad",
    progress: 0,
    error: c.ok ? null : c.message,
    compressible: !c.ok && c.compressible,
  };
}

function FileRow({ f, canEdit, entryTitle, onRemove }: { f: EvidenceItemDto; canEdit: boolean; entryTitle?: string; onRemove?: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const caption = f.text && f.text !== f.fileName && f.text !== entryTitle ? f.text : null;
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-md border border-line px-3 py-2 text-sm" data-testid="entry-file">
      <span className="flex min-w-0 flex-1 flex-col">
        <a href={`/api/v1/files/${f.fileId}`} className="min-w-0 truncate text-link hover:underline">
          {f.fileName}
        </a>
        {caption ? <span className="text-xs text-muted">{caption}</span> : null}
      </span>
      <span className="flex shrink-0 items-center gap-2 text-xs text-muted">
        {f.fileSize ? formatFileSize(f.fileSize) : null}
        {f.scan === "infected" ? <Badge tone="danger" size="sm">Xavfli</Badge> : null}
        {canEdit && onRemove ? (
          confirm ? (
            <>
              <Button type="button" size="xs" variant="danger" onClick={onRemove}>
                Ha, o&apos;chirish
              </Button>
              <Button type="button" size="xs" variant="ghost" onClick={() => setConfirm(false)}>
                Yo&apos;q
              </Button>
            </>
          ) : (
            <Button type="button" size="xs" variant="danger-ghost" iconLeft="trash" onClick={() => setConfirm(true)} aria-label={`Faylni o'chirish: ${f.fileName}`}>
              O&apos;chirish
            </Button>
          )
        ) : null}
      </span>
    </li>
  );
}

function EntryFields({
  initial,
  periodRange,
  busy,
  submitLabel,
  onSubmit,
  onCancel,
  serverFields,
}: {
  initial?: { title: string; note: string | null; eventDate: string | null };
  periodRange: { from: string; to: string };
  busy: boolean;
  submitLabel: string;
  onSubmit: (v: { title: string; note: string | null; eventDate: string | null }) => void;
  onCancel?: () => void;
  serverFields?: Record<string, string> | null;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [date, setDate] = useState(initial?.eventDate ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [fields, setFields] = useState<Record<string, string> | null>(null);
  const f = { ...(serverFields ?? {}), ...(fields ?? {}) };
  const submit = () => {
    const c = checkEntryInput({ title, note, eventDate: date }, periodRange);
    if (!c.ok) return setFields(c.fields);
    setFields(null);
    onSubmit(c.value);
  };
  return (
    <div className="flex flex-col gap-2" data-testid="entry-fields">
      <label className="flex flex-col gap-1 text-sm text-fg">
        Sarlavha* <span className="text-xs text-muted">(tadbir yoki hujjat nomi, {ENTRY_TITLE_MIN}–{ENTRY_TITLE_MAX} belgi)</span>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={ENTRY_TITLE_MAX} invalid={!!f.title} placeholder="Masalan: 12.12 ota-onalar yig'ilishi" aria-label="Yozuv sarlavhasi" />
        {f.title ? <span className="text-xs text-danger-fg">{f.title}</span> : <span className="text-2xs text-subtle">{title.trim().length} / {ENTRY_TITLE_MAX}</span>}
      </label>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,12rem)_1fr]">
        <label className="flex flex-col gap-1 text-sm text-fg">
          Sana <span className="text-xs text-muted">(ixtiyoriy)</span>
          <Input type="date" value={date} min={periodRange.from} max={periodRange.to} onChange={(e) => setDate(e.target.value)} invalid={!!f.eventDate} aria-label="Yozuv sanasi" />
          {f.eventDate ? <span className="text-xs text-danger-fg">{f.eventDate}</span> : null}
        </label>
        <label className="flex flex-col gap-1 text-sm text-fg">
          Izoh <span className="text-xs text-muted">(ixtiyoriy)</span>
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={ENTRY_NOTE_MAX} invalid={!!f.note} aria-label="Yozuv izohi" />
          {f.note ? <span className="text-xs text-danger-fg">{f.note}</span> : null}
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" iconLeft="check" loading={busy} disabled={title.trim().length < ENTRY_TITLE_MIN} onClick={submit}>
          {submitLabel}
        </Button>
        {onCancel ? (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Bekor qilish
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function EntryCard({
  entry,
  index,
  submissionId,
  canEdit,
  periodRange,
  limits,
  onChanged,
}: {
  entry: EvidenceEntryDto;
  index: number;
  submissionId: string;
  canEdit: boolean;
  periodRange: { from: string; to: string };
  limits: EvidenceFileLimits;
  onChanged: () => void;
}) {
  const MAX_FILES_PER_ENTRY = limits.filesPerEntry;
  const MB = formatMb(limits.maxMb);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [serverFields, setServerFields] = useState<Record<string, string> | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const base = `/api/v1/kpi/submissions/${submissionId}`;
  const used = entry.files.length;
  const free = MAX_FILES_PER_ENTRY - used - pending.length;
  const uploading = pending.some((p) => p.state === "uploading");

  function addFiles(list: FileList | File[] | null) {
    if (!list) return;
    const arr = Array.from(list);
    const room = Math.max(0, MAX_FILES_PER_ENTRY - used - pending.length);
    if (arr.length > room) setMsg({ tone: "warning", text: `Yozuvga ko'pi bilan ${MAX_FILES_PER_ENTRY} ta fayl — ${arr.length - room} tasi qo'shilmadi` });
    else setMsg(null);
    setPending((p) => [...p, ...arr.slice(0, room).map((f) => toPending(f, limits.maxBytes))]);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function compress(key: string) {
    const p = pending.find((x) => x.key === key);
    if (!p) return;
    setPending((all) => all.map((x) => (x.key === key ? { ...x, error: "Siqilmoqda…" } : x)));
    const out = await compressImage(p.file, limits.maxBytes);
    setPending((all) =>
      all.map((x) => {
        if (x.key !== key) return x;
        if (!out) return { ...x, state: "bad", compressible: false, error: `Rasmni ${MB} MB gacha siqib bo'lmadi — boshqa fayl tanlang` };
        const nx = toPending(out, limits.maxBytes);
        return { ...nx, key: x.key, title: x.title === x.file.name.slice(0, FILE_TITLE_MAX) ? out.name : x.title, error: nx.error ?? null };
      }),
    );
  }

  async function uploadAll() {
    let okN = 0;
    let dup = false;
    for (const p of pending.filter((x) => x.state === "ready" || x.state === "error")) {
      setPending((all) => all.map((x) => (x.key === p.key ? { ...x, state: "uploading", progress: 0, error: null } : x)));
      const fd = new FormData();
      fd.set("file", p.file);
      fd.set("entryId", entry.id);
      fd.set("title", p.title.trim());
      const r = await uploadXhr(`${base}/files`, fd, (pr) => setPending((all) => all.map((x) => (x.key === p.key ? { ...x, progress: pr } : x))));
      if (r.ok) {
        okN++;
        dup = dup || !!r.body?.data?.duplicate;
        setPending((all) => all.filter((x) => x.key !== p.key));
      } else {
        const text = r.status === 413 ? `Fayl ${MB} MB dan katta` : errText(r.body, "Faylni yuklab bo'lmadi");
        setPending((all) => all.map((x) => (x.key === p.key ? { ...x, state: "error", error: text } : x)));
      }
    }
    if (okN) {
      setMsg(dup ? { tone: "warning", text: `${okN} ta fayl yuklandi. Diqqat: xuddi shu fayl tizimda boshqa dalilda ham bor.` } : { tone: "success", text: `${okN} ta fayl yuklandi` });
      onChanged();
    }
  }

  async function removeFile(fileId: string) {
    const r = await api(`${base}/files/${fileId}`, "DELETE");
    if (r.ok) {
      setMsg({ tone: "success", text: "Fayl savatga o'tkazildi (Savat sahifasidan tiklash mumkin)" });
      onChanged();
    }
    else setMsg({ tone: "danger", text: errText(r.data, "Faylni o'chirib bo'lmadi") });
  }

  async function save(v: { title: string; note: string | null; eventDate: string | null }) {
    setBusy(true);
    const r = await api(`${base}/entries/${entry.id}`, "PATCH", v);
    setBusy(false);
    if (r.ok) {
      setEditing(false);
      setServerFields(null);
      setMsg({ tone: "success", text: "Yozuv saqlandi" });
      onChanged();
    } else {
      setServerFields(r.data?.error?.fields ?? null);
      setMsg({ tone: "danger", text: errText(r.data, "Saqlab bo'lmadi") });
    }
  }

  async function remove() {
    setBusy(true);
    const r = await api(`${base}/entries/${entry.id}`, "DELETE");
    setBusy(false);
    if (r.ok) onChanged();
    else setMsg({ tone: "danger", text: errText(r.data, "Yozuvni o'chirib bo'lmadi") });
  }

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDrag(false);
    if (canEdit && free > 0) addFiles(e.dataTransfer.files);
  };

  return (
    <li className="flex flex-col gap-3 rounded-card border border-line bg-surface p-3 sm:p-4" data-testid="entry-card" aria-label={`Yozuv ${index + 1}: ${entry.title}`}>
      {editing ? (
        <EntryFields initial={entry} periodRange={periodRange} busy={busy} submitLabel="Saqlash" onSubmit={save} onCancel={() => setEditing(false)} serverFields={serverFields} />
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="m-0 break-words text-sm font-semibold text-fg">
              <span className="te-num text-muted">{index + 1}.</span> {entry.title}
            </p>
            <p className="m-0 flex flex-wrap gap-x-2 text-xs text-muted">
              {entry.eventDate ? <span>Sana: {formatDate(entry.eventDate)}</span> : null}
              <span className={cn("te-num", used === 0 ? "text-warning-fg" : undefined)}>
                {used} / {MAX_FILES_PER_ENTRY} fayl
              </span>
              {entry.counted === true ? <Badge size="sm" tone="success">Hisoblandi</Badge> : entry.counted === false ? <Badge size="sm" tone="neutral">Hisoblanmadi</Badge> : null}
            </p>
            {entry.note ? <p className="m-0 whitespace-pre-wrap text-sm text-fg">{entry.note}</p> : null}
          </div>
          {canEdit ? (
            <span className="flex shrink-0 flex-wrap gap-1">
              {confirmDel ? (
                <>
                  <Button type="button" size="xs" variant="danger" loading={busy} onClick={() => void remove()}>
                    Ha, o&apos;chirish
                  </Button>
                  <Button type="button" size="xs" variant="ghost" onClick={() => setConfirmDel(false)}>
                    Yo&apos;q
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" size="xs" variant="ghost" iconLeft="edit" onClick={() => setEditing(true)}>
                    Tahrirlash
                  </Button>
                  <Button type="button" size="xs" variant="danger-ghost" iconLeft="trash" onClick={() => setConfirmDel(true)} aria-label={`Yozuvni o'chirish: ${entry.title}`}>
                    O&apos;chirish
                  </Button>
                </>
              )}
            </span>
          ) : null}
        </div>
      )}
      {confirmDel ? <p className="m-0 text-xs text-muted">Yozuv va uning fayllari savatga o&apos;tadi (tiklash mumkin).</p> : null}

      {entry.files.length ? (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {entry.files.map((f) => (
            <FileRow key={f.id} f={f} canEdit={canEdit} entryTitle={entry.title} onRemove={f.fileId ? () => void removeFile(f.fileId!) : undefined} />
          ))}
        </ul>
      ) : (
        <p className="m-0 text-xs text-warning-fg">Fayl biriktirilmagan — topshirish uchun kamida 1 ta fayl kerak.</p>
      )}

      {canEdit && (free > 0 || pending.length > 0) ? (
        <div
          className={cn("flex flex-col gap-2 rounded-md border border-dashed p-3", drag ? "border-primary bg-primary-soft" : "border-line")}
          onDragOver={(e) => {
            e.preventDefault();
            if (free > 0) setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          data-testid="entry-drop"
        >
          {free > 0 ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Button type="button" size="sm" variant="secondary" iconLeft="plus" onClick={() => inputRef.current?.click()} disabled={uploading}>
                Fayl tanlash
              </Button>
              <span className="text-xs text-muted">
                yoki shu yerga sudrab tashlang · {EVIDENCE_TYPES_TEXT} · har biri ≤ {MB} MB · yana {free} ta
              </span>
              <input ref={inputRef} type="file" multiple accept={EVIDENCE_ACCEPT} className="sr-only" aria-label={`Fayllar: ${entry.title}`} onChange={(e) => addFiles(e.target.files)} disabled={uploading} />
            </div>
          ) : null}
          {pending.length ? (
            <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Yuklanadigan fayllar">
              {pending.map((p) => (
                <li key={p.key} className="flex flex-col gap-1 rounded-md bg-sunken p-2 text-sm" data-testid="pending-file">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-fg">{p.file.name}</span>
                    <span className="te-num shrink-0 text-xs text-muted">{formatFileSize(p.file.size)}</span>
                  </span>
                  {p.state === "ready" || p.state === "error" ? (
                    <label className="flex flex-col gap-0.5 text-xs text-muted">
                      Fayl sarlavhasi (ixtiyoriy)
                      <Input size="sm" value={p.title} maxLength={FILE_TITLE_MAX} onChange={(e) => setPending((all) => all.map((x) => (x.key === p.key ? { ...x, title: e.target.value } : x)))} aria-label={`Fayl sarlavhasi: ${p.file.name}`} />
                    </label>
                  ) : null}
                  {p.state === "uploading" ? (
                    <span className="flex items-center gap-2 text-xs text-muted" role="status">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
                        <span className="block h-full bg-primary transition-[width]" style={{ width: `${p.progress}%` }} />
                      </span>
                      <span className="te-num">{p.progress}%</span>
                    </span>
                  ) : null}
                  {p.error ? <span className={cn("text-xs", p.state === "too_large" && p.compressible ? "text-warning-fg" : "text-danger-fg")}>{p.error}</span> : null}
                  <span className="flex flex-wrap gap-2">
                    {p.state === "too_large" && p.compressible ? (
                      <Button type="button" size="xs" variant="secondary" onClick={() => void compress(p.key)}>
                        Siqish (≤ {MB} MB)
                      </Button>
                    ) : null}
                    {p.state !== "uploading" ? (
                      <Button type="button" size="xs" variant="ghost" iconLeft="x" onClick={() => setPending((all) => all.filter((x) => x.key !== p.key))}>
                        Olib tashlash
                      </Button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {pending.some((p) => p.state === "ready" || p.state === "error") ? (
            <div>
              <Button type="button" size="sm" variant="primary" iconLeft="upload" loading={uploading} onClick={() => void uploadAll()}>
                Yuklash ({pending.filter((p) => p.state === "ready" || p.state === "error").length})
              </Button>
            </div>
          ) : null}
        </div>
      ) : canEdit ? (
        <p className="m-0 text-xs text-muted">
          {used > MAX_FILES_PER_ENTRY
            ? `Fayllar soni chegaradan oshgan (${used} / ${MAX_FILES_PER_ENTRY}): mavjud fayllar saqlanadi, yangisini qo'shib bo'lmaydi.`
            : `Limit: ${MAX_FILES_PER_ENTRY} ta fayl biriktirilgan.`}
        </p>
      ) : null}
      {msg ? (
        <p role="status" className={cn("m-0 text-xs", msg.tone === "danger" ? "text-danger-fg" : msg.tone === "warning" ? "text-warning-fg" : "text-success-fg")}>
          {msg.text}
        </p>
      ) : null}
    </li>
  );
}

export function EvidenceEntries({
  submissionId,
  ensureSubmission,
  entries,
  looseFiles,
  canEdit,
  lockNote,
  maxEntries,
  periodRange,
  limits = DEFAULT_FILE_LIMITS,
  onChanged,
}: {
  submissionId: string | null;
  /** Dalil yo'q bo'lsa — qoralamani yaratadi va id qaytaradi. */
  ensureSubmission: () => Promise<string | null>;
  entries: EvidenceEntryDto[];
  /** Yozuvsiz (eski) fayllar — faqat ko'rish va o'chirish. */
  looseFiles: EvidenceItemDto[];
  canEdit: boolean;
  lockNote: string | null;
  maxEntries: number;
  periodRange: { from: string; to: string };
  /** D-131: fayl chegaralari (Sozlamalar → KPI dalil qoidalari; server bilan bir manba). */
  limits?: EvidenceFileLimits;
  onChanged: () => void;
}) {
  const MB = formatMb(limits.maxMb);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [serverFields, setServerFields] = useState<Record<string, string> | null>(null);
  const fileCount = entries.reduce((n, e) => n + e.files.length, 0);
  const full = entries.length >= maxEntries;

  async function create(v: { title: string; note: string | null; eventDate: string | null }) {
    setBusy(true);
    setMsg(null);
    try {
      const sid = submissionId ?? (await ensureSubmission());
      if (!sid) {
        setMsg({ tone: "danger", text: "Qoralamani yaratib bo'lmadi" });
        return;
      }
      const r = await api(`/api/v1/kpi/submissions/${sid}/entries`, "POST", v);
      if (r.ok) {
        setAdding(false);
        setServerFields(null);
        setMsg({ tone: "success", text: "Yozuv qo'shildi — endi fayllarni biriktiring" });
        onChanged();
      } else {
        setServerFields(r.data?.error?.fields ?? null);
        setMsg({ tone: "danger", text: errText(r.data, "Yozuvni qo'shib bo'lmadi") });
      }
    } catch {
      setMsg({ tone: "danger", text: "Internet aloqasi yo'q" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Yozuvlar" className="flex flex-col gap-3" data-testid="evidence-entries">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="m-0 text-sm font-semibold text-fg">
          Yozuvlar{" "}
          <span className="te-num font-normal text-muted" data-testid="entries-counter">
            {entries.length} / {maxEntries} · {fileCount} fayl
          </span>
        </h3>
        <span className="text-xs text-muted">Har yozuvga 1–{limits.filesPerEntry} fayl, har biri ≤ {MB} MB</span>
      </div>
      {lockNote ? <p className="m-0 text-xs text-muted">{lockNote}</p> : null}
      {entries.length ? (
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {entries.map((e, i) => (
            <EntryCard key={e.id} entry={e} index={i} submissionId={submissionId!} canEdit={canEdit} periodRange={periodRange} limits={limits} onChanged={onChanged} />
          ))}
        </ol>
      ) : (
        <p className="m-0 text-sm text-muted">Yozuv yo&apos;q. Har bir tadbir yoki hujjat uchun alohida yozuv qo&apos;shing.</p>
      )}
      {looseFiles.length ? (
        <div className="flex flex-col gap-1.5">
          <p className="m-0 text-xs text-muted">Yozuvsiz fayllar</p>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {looseFiles.map((f) => (
              <FileRow key={f.id} f={f} canEdit={false} />
            ))}
          </ul>
        </div>
      ) : null}
      {canEdit ? (
        adding ? (
          <div className="rounded-card border border-line bg-sunken p-3 sm:p-4" data-testid="entry-new">
            <EntryFields periodRange={periodRange} busy={busy} submitLabel="Yozuvni qo'shish" onSubmit={(v) => void create(v)} onCancel={() => setAdding(false)} serverFields={serverFields} />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" iconLeft="plus" disabled={full} onClick={() => setAdding(true)} data-testid="entry-add">
              Yozuv qo&apos;shish
            </Button>
            {full ? <span className="text-xs text-muted" data-testid="entries-limit">{entriesOverLimitText(entries.length, maxEntries)}</span> : null}
          </div>
        )
      ) : null}
      {msg ? (
        <p role="status" className={cn("m-0 text-xs", msg.tone === "danger" ? "text-danger-fg" : msg.tone === "warning" ? "text-warning-fg" : "text-success-fg")}>
          {msg.text}
        </p>
      ) : null}
    </section>
  );
}
