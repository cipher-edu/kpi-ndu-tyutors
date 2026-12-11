/**
 * D-94 / SR: tashrif fotosi metama'lumotini tozalash (GPS, qurilma, XMP). Tozalashdan OLDIN `DateTimeOriginal` o'qiladi (`taken_at`).
 * JPEG — APP1 (Exif/XMP) va APP13 (IPTC) olib tashlanadi; ko'rinish buzilmasligi uchun faqat `Orientation` qoldiriladi (minimal EXIF).
 * PNG — `eXIf`, `tEXt`, `iTXt`, `zTXt`, `tIME` bo'laklari; WebP — `EXIF`, `XMP ` bo'laklari (VP8X bayroqlari tuzatiladi).
 * Sof funksiya (I/O yo'q) — unit test bilan tekshiriladi. Format buzilgan bo'lsa `null` (chaqiruvchi faylni rad etadi).
 */

export type SanitizedImage = { buf: Uint8Array; takenAt: Date | null };

/** EXIF vaqti zonasiz — `OffsetTimeOriginal` bo'lmasa Toshkent (UTC+5) deb olinadi. */
function parseExifDate(s: string, offset: string | null): Date | null {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(s);
  if (!m) return null;
  const off = offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : "+05:00";
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${off}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** TIFF (EXIF) blokidan `Orientation` va `DateTimeOriginal`. */
export function readExif(tiff: Uint8Array): { orientation: number | null; takenAt: Date | null } {
  const out = { orientation: null as number | null, takenAt: null as Date | null };
  if (tiff.length < 8) return out;
  const le = tiff[0] === 0x49 && tiff[1] === 0x49;
  if (!le && !(tiff[0] === 0x4d && tiff[1] === 0x4d)) return out;
  const dv = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const u16 = (o: number) => (o + 2 <= tiff.length ? dv.getUint16(o, le) : -1);
  const u32 = (o: number) => (o + 4 <= tiff.length ? dv.getUint32(o, le) : -1);
  const ascii = (o: number, n: number) => (o >= 0 && o + n <= tiff.length ? String.fromCharCode(...tiff.subarray(o, o + n)).replace(/\0.*$/, "") : "");
  const entries = (ifd: number) => {
    const n = u16(ifd);
    const list: { tag: number; type: number; count: number; at: number }[] = [];
    if (n < 0 || n > 512) return list;
    for (let i = 0; i < n; i++) {
      const at = ifd + 2 + i * 12;
      if (at + 12 > tiff.length) break;
      list.push({ tag: u16(at), type: u16(at + 2), count: u32(at + 4), at: at + 8 });
    }
    return list;
  };
  const str = (e: { count: number; at: number }) => (e.count <= 4 ? ascii(e.at, e.count) : ascii(u32(e.at), e.count));
  let exifIfd = -1;
  let dt0: string | null = null;
  for (const e of entries(u32(4))) {
    if (e.tag === 0x0112 && e.type === 3) out.orientation = u16(e.at);
    if (e.tag === 0x8769) exifIfd = u32(e.at);
    if (e.tag === 0x0132 && e.type === 2) dt0 = str(e);
  }
  let dto: string | null = null;
  let off: string | null = null;
  if (exifIfd > 0) {
    for (const e of entries(exifIfd)) {
      if (e.tag === 0x9003 && e.type === 2) dto = str(e);
      if (e.tag === 0x9011 && e.type === 2) off = str(e);
    }
  }
  out.takenAt = parseExifDate(dto ?? dt0 ?? "", off);
  if (out.orientation !== null && (out.orientation < 1 || out.orientation > 8)) out.orientation = null;
  return out;
}

/** Faqat `Orientation` tegli minimal APP1 segmenti (big-endian TIFF). */
function orientationApp1(o: number): Uint8Array {
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0];
  const len = body.length + 2;
  return Uint8Array.from([0xff, 0xe1, len >> 8, len & 0xff, ...body]);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const startsWith = (b: Uint8Array, at: number, s: string) => s.split("").every((c, i) => b[at + i] === c.charCodeAt(0));

export function sanitizeJpeg(buf: Uint8Array): SanitizedImage | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const keep: Uint8Array[] = [buf.subarray(0, 2)];
  let takenAt: Date | null = null;
  let orientation: number | null = null;
  let i = 2;
  let insertAt = 1; // APP0 (JFIF) dan keyin
  let sawScan = false;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd9) {
      keep.push(buf.subarray(i, i + 2));
      i += 2;
      break;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      keep.push(buf.subarray(i, i + 2));
      i += 2;
      continue;
    }
    const len = (buf[i + 2] << 8) | buf[i + 3];
    if (len < 2 || i + 2 + len > buf.length) return null;
    const seg = buf.subarray(i, i + 2 + len);
    if (marker === 0xda) {
      // SOS: qolgan hammasi siqilgan ma'lumot (EOI gacha).
      keep.push(buf.subarray(i));
      i = buf.length;
      sawScan = true;
      break;
    }
    if (marker === 0xe1) {
      if (startsWith(buf, i + 4, "Exif\0\0")) {
        const ex = readExif(buf.subarray(i + 10, i + 2 + len));
        takenAt ??= ex.takenAt;
        orientation ??= ex.orientation;
      }
    } else if (marker === 0xed || marker === 0xfe) {
      // APP13 (IPTC/Photoshop), COM — tashlanadi
    } else {
      keep.push(seg);
      if (marker === 0xe0) insertAt = keep.length;
    }
    i += 2 + len;
  }
  if (!sawScan) return null;
  if (orientation && orientation !== 1) keep.splice(insertAt, 0, orientationApp1(orientation));
  return { buf: concat(keep), takenAt };
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_DROP = new Set(["eXIf", "tEXt", "iTXt", "zTXt", "tIME"]);

export function sanitizePng(buf: Uint8Array): SanitizedImage | null {
  if (buf.length < 8 || PNG_SIG.some((b, k) => buf[k] !== b)) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const keep: Uint8Array[] = [buf.subarray(0, 8)];
  let takenAt: Date | null = null;
  let i = 8;
  while (i + 12 <= buf.length) {
    const len = dv.getUint32(i);
    const end = i + 12 + len;
    if (end > buf.length) return null;
    const type = String.fromCharCode(...buf.subarray(i + 4, i + 8));
    if (type === "eXIf") takenAt ??= readExif(buf.subarray(i + 8, i + 8 + len)).takenAt;
    if (!PNG_DROP.has(type)) keep.push(buf.subarray(i, end));
    i = end;
    if (type === "IEND") break;
  }
  return { buf: concat(keep), takenAt };
}

export function sanitizeWebp(buf: Uint8Array): SanitizedImage | null {
  if (buf.length < 12 || !startsWith(buf, 0, "RIFF") || !startsWith(buf, 8, "WEBP")) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const keep: Uint8Array[] = [];
  let takenAt: Date | null = null;
  let i = 12;
  while (i + 8 <= buf.length) {
    const type = String.fromCharCode(...buf.subarray(i, i + 4));
    const len = dv.getUint32(i + 4, true);
    const end = i + 8 + len + (len & 1);
    if (i + 8 + len > buf.length) return null;
    if (type === "EXIF") {
      const d = buf.subarray(i + 8, i + 8 + len);
      takenAt ??= readExif(startsWith(d, 0, "Exif\0\0") ? d.subarray(6) : d).takenAt;
    } else if (type !== "XMP ") {
      const chunk = Uint8Array.from(buf.subarray(i, Math.min(end, buf.length)));
      if (type === "VP8X" && chunk.length > 8) chunk[8] &= ~(0x08 | 0x04);
      keep.push(chunk);
    }
    i = end;
  }
  const body = concat(keep);
  const head = new Uint8Array(12);
  head.set(buf.subarray(0, 12));
  new DataView(head.buffer).setUint32(4, body.length + 4, true);
  return { buf: concat([head, body]), takenAt };
}

/** Mime bo'yicha tozalash; rasm bo'lmasa (PDF) — o'zgarishsiz. */
export function sanitizeImage(buf: Uint8Array, mime: string): SanitizedImage | null {
  if (mime === "image/jpeg") return sanitizeJpeg(buf);
  if (mime === "image/png") return sanitizePng(buf);
  if (mime === "image/webp") return sanitizeWebp(buf);
  return { buf, takenAt: null };
}
