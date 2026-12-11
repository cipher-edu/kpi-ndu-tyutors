/**
 * D-129 · Klientda rasmni ≤ 2 MB ga siqish (paketsiz): `createImageBitmap` → canvas → JPEG. Avval o'lcham (uzun tomon ≤ 2560 px),
 * so'ng sifat (0.85 → 0.5) va kerak bo'lsa o'lcham yana kamaytiriladi. EXIF (joylashuv) saqlanmaydi. Uddalanmasa — null.
 */
export async function compressImage(file: File, maxBytes: number): Promise<File | null> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    return null;
  }
  const base = file.name.replace(/\.[^.]+$/, "") || "rasm";
  let side = Math.min(2560, Math.max(bmp.width, bmp.height));
  try {
    for (let round = 0; round < 4; round++) {
      const scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#fff"; // PNG shaffofligi → oq fon (JPEG)
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      for (const q of [0.85, 0.75, 0.65, 0.5]) {
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", q));
        if (blob && blob.size <= maxBytes) return new File([blob], `${base}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
      }
      side = Math.round(side * 0.7);
    }
    return null;
  } finally {
    bmp.close();
  }
}
