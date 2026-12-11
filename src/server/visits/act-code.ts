/**
 * D-126 · Tashrif akti: raqam formati va ochiq tekshirish kodi (sof funksiyalar, unit test qilinadi).
 *
 *  - Akt raqami: `YYYY/<fakultet kodi>/<ketma-ket 4 xona>` (masalan `2026/IQT/0007`); ketma-ketlik (yil × fakultet) bo'yicha,
 *    DB'da UNIQUE (servis `acts.ts` tranzaksiyada keyingi raqamni oladi).
 *  - Tekshirish kodi (QR → `/verify/act/<code>`): `<nonce>.<imzo>` — nonce 16 tasodifiy bayt (base64url), imzo
 *    HMAC-SHA256(kalit, "visit_act:" + nonce) ning birinchi 16 bayti. Taxmin qilib bo'lmaydi (128 + 128 bit); imzosiz/soxta kod
 *    DB'ga murojaatsiz rad etiladi. Kalit: `VISIT_ACT_KEY` → `PII_HASH_KEY` (≥ 32); production'da yo'q → xato;
 *    dev — `DEV_SYNC_TOKEN` dan hosila (server qayta yoqilsa ham chop etilgan QR ishlaydi), u ham yo'q → jarayon kaliti.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const G = globalThis as unknown as { __visitActDevKey?: string };

function key(): string {
  for (const k of [process.env.VISIT_ACT_KEY, process.env.PII_HASH_KEY]) {
    const v = k?.trim();
    if (v && v.length >= 32) return v;
  }
  if (process.env.NODE_ENV === "production") throw new Error("VISIT_ACT_KEY yoki PII_HASH_KEY o'rnatilmagan");
  const dev = process.env.DEV_SYNC_TOKEN?.trim();
  if (dev && dev.length >= 24) return createHash("sha256").update(`tyutor-erp-dev-visit-act:${dev}`).digest("hex");
  return (G.__visitActDevKey ??= randomBytes(32).toString("hex"));
}

const sig = (nonce: string) => createHmac("sha256", key()).update(`visit_act:${nonce}`, "utf8").digest().subarray(0, 16).toString("base64url");

export const ACT_CODE_RE = /^([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})$/;

export function newActNonce(): string {
  return randomBytes(16).toString("base64url");
}

export function actCode(nonce: string): string {
  return `${nonce}.${sig(nonce)}`;
}

/** Imzo to'g'ri → nonce; aks holda null (timing-safe). */
export function verifyActCode(code: string | null | undefined): string | null {
  const m = typeof code === "string" ? ACT_CODE_RE.exec(code) : null;
  if (!m) return null;
  const want = Buffer.from(sig(m[1]));
  const got = Buffer.from(m[2]);
  return want.length === got.length && timingSafeEqual(want, got) ? m[1] : null;
}

/** Fakultet kodi → raqam bo'lagi: lotin harf/raqam/defis, ≤ 12; bo'sh → `F<hemisId>` yoki `F0`. */
export function facultyCodePart(code: string | null | undefined, hemisId?: number | string | null): string {
  const c = (code ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, "")
    .slice(0, 12);
  if (c) return c;
  return hemisId != null && String(hemisId).match(/^\d+$/) ? `F${hemisId}` : "F0";
}

export function formatActNumber(year: number, facultyPart: string, seq: number): string {
  return `${year}/${facultyPart}/${String(seq).padStart(4, "0")}`;
}

/** Akt yili — tashrif sanasining Toshkent yili. */
export function actYear(visitedAt: Date): number {
  return Number(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tashkent",
      year: "numeric",
    }).format(visitedAt),
  );
}

/** Manzilni qisqartirish (sezgir ruxsat yo'q): faqat birinchi 2 bo'lak (viloyat/tuman), qolgani "…". */
export function shortAddress(a: string | null | undefined): string | null {
  if (!a) return null;
  const parts = a
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  return parts.length > 2 ? `${parts.slice(0, 2).join(", ")}, …` : parts.length === 2 ? `${parts[0]}, …` : "…";
}

// ---------------------------------------------------------------------------------------------
// D-127 · Fakultet qisqa kodi (akt raqamidagi bo'lak, masalan "TAR"): admin xaritasi > avtomatik (nomdan).
// ---------------------------------------------------------------------------------------------

/** Qisqa kod shakli: 2–4 lotin bosh harf. */
export const SHORT_CODE_RE = /^[A-Z]{2,4}$/;

const CYR: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "yo",
  ж: "j",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "x",
  ц: "s",
  ч: "ch",
  ш: "sh",
  щ: "sh",
  ъ: "",
  ы: "i",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
  ў: "o",
  қ: "q",
  ғ: "g",
  ҳ: "h",
};
/** Nomdagi umumiy so'zlar (kodga kirmaydi). */
const STOP = new Set(["va", "hamda", "fakulteti", "fakultet", "fakultetlari", "faculty", "of", "and", "the", "instituti", "bo'yicha", "boyicha"]);

/** Nom → lotin so'zlar (kirill transliteratsiya, apostroflar olib tashlanadi, umumiy so'zlarsiz). */
export function nameWords(name: string | null | undefined): string[] {
  const lat = [...(name ?? "").toLowerCase()].map((c) => CYR[c] ?? c).join("");
  return lat
    .replace(/[''ʻʼ`’‘]/g, "")
    .split(/[^a-z]+/)
    .filter((w) => w.length > 0 && !STOP.has(w));
}

/** Avtomatik kod: bitta so'z → birinchi 3 harf ("Tarix fakulteti" → TAR); bir nechta → bosh harflar (≤ 4) ("Aniq fanlar" → AF). */
export function autoShortCode(name: string | null | undefined): string {
  const w = nameWords(name);
  if (!w.length) return "";
  if (w.length === 1) return w[0].slice(0, 3).toUpperCase();
  return w
    .slice(0, 4)
    .map((x) => x[0])
    .join("")
    .toUpperCase();
}

/** Kod nomzodlari (unikallik uchun): asosiy, so'ng harflarni uzaytirish, oxirgi harfni almashtirish. Hammasi 2–4 harf. */
export function shortCodeCandidates(name: string | null | undefined): string[] {
  const w = nameWords(name);
  const base = autoShortCode(name);
  const letters = w.join("").toUpperCase();
  const out: string[] = [];
  const add = (c: string) => {
    if (SHORT_CODE_RE.test(c) && !out.includes(c)) out.push(c);
  };
  add(base);
  if (w.length > 1) {
    // bosh harflar + birinchi so'zning 2-harfi ("TFT" → "TAFT"), birinchi so'zning 3–4 harfi
    add(
      (
        w[0].slice(0, 2) +
        w
          .slice(1, 3)
          .map((x) => x[0])
          .join("")
      ).toUpperCase(),
    );
    add(w[0].slice(0, 3).toUpperCase());
    add(w[0].slice(0, 4).toUpperCase());
  }
  add(letters.slice(0, 3));
  add(letters.slice(0, 4));
  add(letters.slice(0, 2));
  const stem = (base || letters || "FK").slice(0, 3).padEnd(2, "X");
  for (const len of [3, 4]) {
    const head = stem.slice(0, len - 1).padEnd(len - 1, "X");
    for (let i = 0; i < 26; i++) add(head + String.fromCharCode(65 + i));
  }
  return out;
}

export type FacultyForCode = {
  id: string;
  name: string;
  /** shu fakultet oldingi aktlarida ishlatilgan bo'lak (barqarorlik). */ used?: string[];
};

/**
 * Fakultet → qisqa kod: (1) admin xaritasi (`explicit`), (2) fakultetning o'zi avval ishlatgan qisqa kodi, (3) avtomatik nomzodlar.
 * `reserved` — boshqa fakultetlar aktlarida ishlatilgan bo'laklar (ketma-ketlik aralashmasin). Natija unikal; nomzod qolmasa — kod yo'q.
 */
export function assignShortCodes(faculties: FacultyForCode[], explicit: Record<string, string>, reserved: Map<string, string> = new Map()): Map<string, { code: string; auto: boolean }> {
  const out = new Map<string, { code: string; auto: boolean }>();
  const taken = new Set<string>();
  const free = (c: string, id: string) => !taken.has(c) && (!reserved.has(c) || reserved.get(c) === id);
  for (const f of faculties) {
    const c = explicit[f.id];
    if (c && SHORT_CODE_RE.test(c) && free(c, f.id)) {
      out.set(f.id, { code: c, auto: false });
      taken.add(c);
    }
  }
  const rest = faculties.filter((f) => !out.has(f.id)).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  for (const f of rest) {
    const prev = (f.used ?? []).find((c) => SHORT_CODE_RE.test(c) && free(c, f.id));
    if (prev) {
      out.set(f.id, { code: prev, auto: true });
      taken.add(prev);
    }
  }
  for (const f of rest) {
    if (out.has(f.id)) continue;
    const c = shortCodeCandidates(f.name).find((x) => free(x, f.id));
    if (c) {
      out.set(f.id, { code: c, auto: true });
      taken.add(c);
    }
  }
  return out;
}
