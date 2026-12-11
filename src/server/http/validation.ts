/**
 * B3 · Kirish validatsiyasi (zod) va JSON tanani xavfsiz o'qish (§9.1: ≤ 64 KB, aks holda 413; JSON emas → 415).
 * zod xabarlari o'zbekcha (global konfiguratsiya: shu modul import qilinganda bir marta o'rnatiladi).
 */
import { z } from "zod";
import { PayloadTooLargeError, UnsupportedMediaTypeError, ValidationError, type FieldErrors } from "./errors";

type Iss = {
  code?: string;
  input?: unknown;
  expected?: string;
  minimum?: unknown;
  maximum?: unknown;
  origin?: string;
  format?: string;
  inclusive?: boolean;
};

function uzMessage(iss: Iss): string | undefined {
  switch (iss.code) {
    case "invalid_type":
      if (iss.input === undefined || iss.input === null) return "Majburiy maydon";
      if (iss.expected === "int") return "Butun son bo'lishi kerak";
      if (iss.expected === "number") return "Son bo'lishi kerak";
      if (iss.expected === "string") return "Matn bo'lishi kerak";
      if (iss.expected === "boolean") return "Ha/yo'q qiymati bo'lishi kerak";
      if (iss.expected === "array") return "Ro'yxat bo'lishi kerak";
      if (iss.expected === "object") return "Obyekt bo'lishi kerak";
      return "Qiymat turi noto'g'ri";
    case "too_small":
      if (iss.origin === "string") return Number(iss.minimum) <= 1 ? "Majburiy maydon" : `Kamida ${iss.minimum} ta belgi`;
      if (iss.origin === "array" || iss.origin === "set") return `Kamida ${iss.minimum} ta element`;
      return `Kamida ${iss.minimum}${iss.inclusive === false ? " dan katta" : ""}`;
    case "too_big":
      if (iss.origin === "string") return `Ko'pi bilan ${iss.maximum} ta belgi`;
      if (iss.origin === "array" || iss.origin === "set") return `Ko'pi bilan ${iss.maximum} ta element`;
      return `Ko'pi bilan ${iss.maximum}`;
    case "invalid_format":
      if (iss.format === "date") return "Sana formati: YYYY-MM-DD";
      if (iss.format === "datetime") return "Sana-vaqt formati noto'g'ri (ISO 8601)";
      if (iss.format === "url") return "Havola noto'g'ri";
      if (iss.format === "email") return "Email noto'g'ri";
      if (iss.format === "uuid") return "Identifikator noto'g'ri";
      return "Format noto'g'ri";
    case "invalid_value":
      return "Ruxsat etilmagan qiymat";
    case "unrecognized_keys":
      return "Noma'lum maydon";
    case "invalid_union":
      return "Qiymat noto'g'ri";
    default:
      return undefined;
  }
}
z.config({ ...z.locales.uz(), customError: (iss) => uzMessage(iss as unknown as Iss) });

/** zod xatolari → `{ "items.0.qty": "xabar" }` (har yo'l uchun birinchi xabar). */
export function zodFieldErrors(error: z.ZodError): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_";
    if (!(key in fields)) fields[key] = issue.message;
  }
  return fields;
}

/** Ixtiyoriy kirishni tekshiradi (Server Actions, servislar). Xato → ValidationError (400, `fields`). */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw new ValidationError("Ma'lumotlar noto'g'ri", zodFieldErrors(r.error));
  return r.data;
}

export const DEFAULT_MAX_BODY = 64 * 1024;

/** JSON tanani o'qiydi (hajm cheklovi, Content-Type tekshiruvi), sxemasiz. */
export async function readJson(req: Request, opts: { maxBytes?: number } = {}): Promise<unknown> {
  const max = opts.maxBytes ?? DEFAULT_MAX_BODY;
  const ct = req.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(ct)) throw new UnsupportedMediaTypeError("Content-Type application/json bo'lishi kerak");
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > max) throw new PayloadTooLargeError();
  const text = new TextDecoder("utf-8", { fatal: false }).decode(await readBytesLimited(req, max));
  if (!text.trim()) throw new ValidationError("So'rov tanasi bo'sh");
  try {
    return JSON.parse(text);
  } catch {
    throw new ValidationError("JSON noto'g'ri");
  }
}

/** JSON tanani o'qib zod bilan tekshiradi. */
export async function parseBody<S extends z.ZodType>(req: Request, schema: S, opts: { maxBytes?: number } = {}): Promise<z.output<S>> {
  return parseInput(schema, await readJson(req, opts));
}

/** Tanani o'qiydi; `max` baytdan oshishi bilan 413 (chunked tanalarda ham). */
export async function readBytesLimited(req: Request, max: number): Promise<Uint8Array> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw new PayloadTooLargeError();
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return buf;
}

/** Multipart sarlavha/chegaralar uchun zaxira (fayl hajmi chegarasidan tashqari). */
export const MULTIPART_OVERHEAD = 64 * 1024;

/**
 * S-W4-04: multipart tanani hajm chegarasi bilan o'qiydi — `formData()` butun tanani buferlashidan OLDIN.
 * 1) `Content-Length` > `maxBytes` → darhol 413 (tana o'qilmaydi); 2) sarlavhasiz/yolg'on (chunked) tana — oqim sanagichi
 * `maxBytes` dan oshishi bilan uziladi → 413. `maxBytes` — butun tana (fayl chegarasi + `MULTIPART_OVERHEAD`).
 */
export async function readFormDataLimited(req: Request, maxBytes: number): Promise<FormData> {
  const ct = req.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\b/i.test(ct)) throw new UnsupportedMediaTypeError("multipart/form-data kutilgan");
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await req.body?.cancel().catch(() => {});
    throw new PayloadTooLargeError();
  }
  if (!req.body) throw new ValidationError("So'rov tanasi bo'sh");
  let total = 0;
  let tooLarge = false;
  const limiter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctl) {
      total += chunk.byteLength;
      if (total > maxBytes) {
        tooLarge = true;
        ctl.error(new PayloadTooLargeError());
        return;
      }
      ctl.enqueue(chunk);
    },
  });
  try {
    return await new Response(req.body.pipeThrough(limiter), { headers: { "content-type": ct } }).formData();
  } catch (e) {
    if (tooLarge) throw new PayloadTooLargeError();
    if (e instanceof PayloadTooLargeError) throw e;
    throw new ValidationError("Multipart tana noto'g'ri");
  }
}

/* ───────── Umumiy zod bloklari (§6, §9.1) ───────── */

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const zId = z.string().regex(UUID_RE, "Identifikator noto'g'ri");
/** HEMIS identifikatori (`hemisId`) — musbat butun son. */
export const zHemisId = z.coerce.number().int().min(1).max(2_147_483_647);
/** Optimistik qulf versiyasi (§6: `version int`). */
export const zVersion = z.coerce.number().int().min(0).max(2_147_483_647);

/** Sana `YYYY-MM-DD` (haqiqiy kalendar sanasi). */
export const zDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Sana formati: YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Sana noto'g'ri");

/** Vaqt ISO 8601, mintaqa bilan (masalan `2027-01-12T10:00:00+05:00`). */
export const zDateTime = z.iso.datetime({ offset: true });

/** Ball (2 xona, 0..1000). API'da number, DB'da numeric(6,2) (D-40). */
export const zScore = z
  .number()
  .min(0)
  .max(1000)
  .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, "Ko'pi bilan 2 xona kasr");

/** Ko'p tilli nom `{ uz, ru?, en? }` (§6). */
export const zI18n = z.object({
  uz: z.string().trim().min(1, "O'zbekcha matn majburiy").max(5000),
  ru: z.string().trim().max(5000).optional(),
  en: z.string().trim().max(5000).optional(),
});

/** http/https havola (dalil URL'lari uchun; javascript:/data: rad etiladi). */
export const zHttpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((s) => {
    try {
      const u = new URL(s);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch {
      return false;
    }
  }, "Havola http(s) bo'lishi kerak");
