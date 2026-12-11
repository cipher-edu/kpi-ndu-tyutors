/**
 * D-118: tashrif fotosi klientda — 2048 px gacha kichraytirish (canvas, JPEG 0.85) va asl EXIF `DateTimeOriginal`.
 * Canvas qayta kodlashda EXIF (GPS ham) yo'qoladi; vaqt asl fayldan o'qilib alohida `takenAt` sifatida yuboriladi
 * (server faqat fayl EXIF'i bo'lmasa ishlatadi). EXIF o'quvchi — server bilan bir xil sof funksiya (`readExif`).
 */
import { readExif } from "@/server/visits/image";

export const PHOTO_MAX_PX = 2048;
export const PHOTO_QUALITY = 0.85;

/** JPEG APP1 "Exif\0\0" → TIFF → `DateTimeOriginal` (ISO) yoki null. */
export async function readTakenAt(file: Blob): Promise<string | null> {
  try {
    const b = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
    if (b[0] !== 0xff || b[1] !== 0xd8) return null;
    let i = 2;
    while (i + 4 < b.length && b[i] === 0xff) {
      const marker = b[i + 1];
      const len = (b[i + 2] << 8) | b[i + 3];
      if (marker === 0xda || len < 2) break;
      if (marker === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
        const t = readExif(b.subarray(i + 10, Math.min(b.length, i + 2 + len))).takenAt;
        return t ? t.toISOString() : null;
      }
      i += 2 + len;
    }
  } catch {
    /* o'qib bo'lmadi */
  }
  return null;
}

async function decode(file: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {
      /* fallback: <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** Uzun tomoni ≤ 2048 px, JPEG 0.85. Dekodlab bo'lmasa (masalan HEIC qo'llab-quvvatlanmasa) xato. */
export async function resizePhoto(file: Blob, max = PHOTO_MAX_PX, quality = PHOTO_QUALITY): Promise<Blob> {
  const img = await decode(file);
  try {
    const k = Math.min(1, max / Math.max(img.w, img.h));
    const w = Math.max(1, Math.round(img.w * k));
    const h = Math.max(1, Math.round(img.h * k));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.drawImage(img.src, 0, 0, w, h);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob"))), "image/jpeg", quality));
  } finally {
    img.close();
  }
}
