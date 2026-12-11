/**
 * D-126 · Internetsiz tashrif navbati (IndexedDB, paketsiz).
 *
 * Yozuv = forma maydonlari (FormData'ning matn qiymatlari — server action bilan AYNAN bir xil tahlil), qurilmada saqlangan
 * moment (`recordedAt`), jonli kamera suratlari (Blob + `capturedAt` + GPS), sahifa ochilganda olingan capture token va
 * foydalanuvchi id (boshqa akkaunt bilan yuborilmaydi). Yuborish (`syncQueue`): server action `createVisitAction`
 * (`offlineRecordedAt` maydoni bilan — server: ≤ 72 soat, GPS/surat oynasi shu vaqtga nisbatan, avto-qabul yo'q) → fayllar
 * `POST /api/v1/visits/:id/files`. Idempotent: `clientRequestId` (takror → mavjud tashrif), yuklangan fayl kalitlari saqlanadi.
 * Tarmoq xatosi → navbatda qoladi (keyingi urinish); server rad etsa → "xato" (sabab ko'rinadi, qo'lda qayta urinish/o'chirish).
 */
import { appendCapture, type CaptureMeta } from "../photo.client";

export const OFFLINE_MAX_AGE_MS = 72 * 3600_000;
export const QUEUE_EVENT = "te-offline-queue";
const DB_NAME = "tyutor-erp-offline";
const STORE = "visits";

export type QueuedFile = { key: string; kind: "photo" | "act"; name: string; blob: Blob; capture: CaptureMeta | null; done?: boolean; error?: string };
export type QueueStatus = "queued" | "sending" | "error";
export type QueueItem = {
  id: string;
  userId: string;
  recordedAt: string;
  label: string;
  fields: [string, string][];
  files: QueuedFile[];
  captureToken: string | null;
  visitId: string | null;
  status: QueueStatus;
  attempts: number;
  lastError: string | null;
  lastTriedAt: string | null;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    if (typeof indexedDB === "undefined") return rej(new Error("IndexedDB yo'q"));
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: "id" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error ?? new Error("IndexedDB ochilmadi"));
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((res, rej) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => res(req.result);
      t.onerror = () => rej(t.error ?? req.error ?? new Error("IndexedDB xatosi"));
      t.onabort = () => rej(t.error ?? new Error("IndexedDB bekor qilindi"));
    });
  } finally {
    db.close();
  }
}

const notify = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(QUEUE_EVENT));
};

export async function listQueue(userId?: string): Promise<QueueItem[]> {
  try {
    const all = (await tx<QueueItem[]>("readonly", (s) => s.getAll() as IDBRequest<QueueItem[]>)) ?? [];
    return all.filter((x) => !userId || x.userId === userId).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  } catch {
    return [];
  }
}

export async function putItem(item: QueueItem): Promise<void> {
  await tx("readwrite", (s) => s.put(item));
  notify();
}

export async function removeItem(id: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(id));
  notify();
}

/** Forma → navbat yozuvi. `fields` — FormData'ning matn qiymatlari (fayl maydonlari yo'q). */
export async function enqueueVisit(p: {
  id: string;
  userId: string;
  label: string;
  form: FormData;
  files: { key: string; kind: "photo" | "act"; name: string; blob: Blob; capture: CaptureMeta | null }[];
  captureToken: string | null;
  visitId?: string | null;
  recordedAt?: number;
}): Promise<QueueItem> {
  const fields: [string, string][] = [];
  p.form.forEach((v, k) => {
    if (typeof v === "string") fields.push([k, v]);
  });
  const item: QueueItem = {
    id: p.id,
    userId: p.userId,
    recordedAt: new Date(p.recordedAt ?? Date.now()).toISOString(),
    label: p.label,
    fields,
    files: p.files.map((f) => ({ key: f.key, kind: f.kind, name: f.name, blob: f.blob, capture: f.capture })),
    captureToken: p.captureToken,
    visitId: p.visitId ?? null,
    status: "queued",
    attempts: 0,
    lastError: null,
    lastTriedAt: null,
  };
  await putItem(item);
  return item;
}

export const isExpired = (it: Pick<QueueItem, "recordedAt">, now = Date.now()) => now - Date.parse(it.recordedAt) > OFFLINE_MAX_AGE_MS;

type CreateAction = (prev: null, form: FormData) => Promise<{ ok: boolean; message: string; id?: string; fields?: Record<string, string> } | null>;

class NetworkError extends Error {}

async function uploadFile(visitId: string, f: QueuedFile, token: string | null): Promise<string | null> {
  const fd = new FormData();
  fd.set("kind", f.kind);
  fd.set("file", f.blob, f.name);
  if (f.capture) appendCapture(fd, f.capture, token);
  let res: Response;
  try {
    res = await fetch(`/api/v1/visits/${visitId}/files`, { method: "POST", body: fd, headers: { "x-requested-with": "fetch" } });
  } catch {
    throw new NetworkError("Internet aloqasi yo'q");
  }
  if (res.ok) return null;
  if (res.status === 401) throw new NetworkError("Sessiya tugagan — tizimga qayta kiring");
  if (res.status >= 500) throw new NetworkError(`Server vaqtincha javob bermadi (HTTP ${res.status})`);
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return res.status === 413 ? "Fayl juda katta" : (body?.error?.message ?? `Yuklab bo'lmadi (HTTP ${res.status})`);
}

/** Bitta yozuvni yuborish. Qaytaradi: "done" | "queued" (tarmoq) | "error" (server rad etdi). */
async function sendOne(item: QueueItem, action: CreateAction): Promise<"done" | "queued" | "error"> {
  const save = (patch: Partial<QueueItem>) => putItem({ ...item, ...patch } as QueueItem).then(() => Object.assign(item, patch));
  await save({ status: "sending", attempts: item.attempts + 1, lastTriedAt: new Date().toISOString() });
  try {
    if (!item.visitId) {
      const fd = new FormData();
      for (const [k, v] of item.fields) fd.append(k, v);
      fd.set("offlineRecordedAt", item.recordedAt);
      let r: Awaited<ReturnType<CreateAction>>;
      try {
        r = await action(null, fd);
      } catch {
        throw new NetworkError("Internet aloqasi yo'q");
      }
      if (!r?.ok || !r.id) {
        const detail = r?.fields ? Object.values(r.fields).filter(Boolean).join("; ") : "";
        await save({ status: "error", lastError: `${r?.message ?? "Server rad etdi"}${detail ? `: ${detail}` : ""}` });
        return "error";
      }
      await save({ visitId: r.id });
    }
    const errs: string[] = [];
    for (const f of item.files) {
      if (f.done) continue;
      const e = await uploadFile(item.visitId!, f, item.captureToken);
      f.done = !e;
      f.error = e ?? undefined;
      if (e) errs.push(`${f.name}: ${e}`);
      await save({ files: [...item.files] });
    }
    if (errs.length) {
      await save({ status: "error", lastError: `Tashrif saqlandi, lekin fayllar yuklanmadi — ${errs.join("; ")}` });
      return "error";
    }
    await removeItem(item.id);
    return "done";
  } catch (e) {
    await save({ status: "queued", lastError: e instanceof Error ? e.message : "Internet aloqasi yo'q" });
    return "queued";
  }
}

let running: Promise<{ sent: number; failed: number; left: number }> | null = null;

/**
 * Navbatni yuborish (bir vaqtda bitta jarayon). `only` — faqat shu yozuv (qo'lda "Qayta urinish"; xato holatidagini ham).
 * Avtomatik rejimda "xato" holatidagilar qayta yuborilmaydi (server sababni aytgan — foydalanuvchi qaror qiladi).
 */
export function syncQueue(userId: string, action: CreateAction, opts: { only?: string } = {}): Promise<{ sent: number; failed: number; left: number }> {
  if (running) return running;
  running = (async () => {
    let sent = 0;
    let failed = 0;
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return { sent, failed, left: (await listQueue(userId)).length };
      for (const it of await listQueue(userId)) {
        if (opts.only ? it.id !== opts.only : it.status === "error") continue;
        const r = await sendOne(it, action);
        if (r === "done") sent++;
        else if (r === "error") failed++;
        else break; // tarmoq yo'q — keyingi safar
      }
      return { sent, failed, left: (await listQueue(userId)).length };
    } finally {
      running = null;
    }
  })();
  return running;
}
