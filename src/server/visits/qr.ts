/**
 * D-126 · Paketsiz QR kod generatori (ISO/IEC 18004): bayt rejimi (UTF-8), xatoni tuzatish darajasi M, versiya 1–10
 * (M darajada ≤ 213 bayt — tekshirish havolasi uchun yetarli). Reed–Solomon GF(256) (primitiv 0x11D), bloklarni
 * aralashtirish (interleave), 8 niqobdan jarima bo'yicha eng yaxshisi, format (BCH 0x537, XOR 0x5412) va versiya
 * (BCH 0x1F25, v ≥ 7) ma'lumoti. Sof funksiyalar — server komponentlarida SVG sifatida chiziladi (brauzer JS'i kerak emas).
 */

/** M darajasi: [blokdagi EC kodso'zlar, 1-guruh bloklar, 1-guruh ma'lumot kodso'zlari, 2-guruh bloklar, 2-guruh ma'lumot]. */
const EC_M: Record<number, [number, number, number, number, number]> = {
  1: [10, 1, 16, 0, 0],
  2: [16, 1, 28, 0, 0],
  3: [26, 1, 44, 0, 0],
  4: [18, 2, 32, 0, 0],
  5: [24, 2, 43, 0, 0],
  6: [16, 4, 27, 0, 0],
  7: [18, 4, 31, 0, 0],
  8: [22, 2, 38, 2, 39],
  9: [22, 3, 36, 2, 37],
  10: [26, 4, 43, 1, 44],
};
const ALIGN: Record<number, number[]> = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };
const REMAINDER_BITS: Record<number, number> = { 1: 0, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 0, 8: 0, 9: 0, 10: 0 };
export const QR_MAX_VERSION = 10;
/** Format ma'lumotidagi EC darajasi bitlari: L=01, M=00, Q=11, H=10. */
const EC_BITS_M = 0;

export const dataCodewords = (v: number): number => {
  const [, b1, d1, b2, d2] = EC_M[v];
  return b1 * d1 + b2 * d2;
};

/* ───────── GF(256) / Reed–Solomon ───────── */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
export const gfMul = (a: number, b: number): number => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

/** Generator ko'phad (yuqori daraja birinchi, bosh koeffitsient 1 tashlab yuborilgan): Π (x − αⁱ), i = 0..n−1. */
function rsGenerator(n: number): number[] {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array<number>(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      next[j] ^= g[j];
      next[j + 1] ^= gfMul(g[j], EXP[i]);
    }
    g = next;
  }
  return g.slice(1);
}

/** Ma'lumot kodso'zlari → `n` ta EC kodso'z (bo'lishdan qoldiq). */
export function rsEncode(data: readonly number[], n: number): number[] {
  const g = rsGenerator(n);
  const rem = new Array<number>(n).fill(0);
  for (const d of data) {
    const factor = d ^ rem[0];
    rem.shift();
    rem.push(0);
    for (let i = 0; i < n; i++) rem[i] ^= gfMul(g[i], factor);
  }
  return rem;
}

/* ───────── kodlash ───────── */

const utf8 = (s: string): number[] => Array.from(new TextEncoder().encode(s));

/** Eng kichik mos versiya (bayt rejimi, M). Sig'masa — xato. */
export function pickVersion(byteLen: number): number {
  for (let v = 1; v <= QR_MAX_VERSION; v++) {
    const cc = v <= 9 ? 8 : 16;
    if (4 + cc + byteLen * 8 <= dataCodewords(v) * 8) return v;
  }
  throw new Error(`QR: ${byteLen} bayt sig'maydi (≤ v${QR_MAX_VERSION}, M)`);
}

/** Bayt rejimi bit oqimi → ma'lumot kodso'zlari (terminator + 0xEC/0x11 to'ldirish). */
export function encodeData(bytes: readonly number[], v: number): number[] {
  const bits: number[] = [];
  const put = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, v <= 9 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const cap = dataCodewords(v) * 8;
  put(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; out.length < dataCodewords(v); pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

/** Bloklarga bo'lish, har blokka EC, aralashtirish → yakuniy kodso'zlar. */
export function interleave(data: readonly number[], v: number): number[] {
  const [ec, b1, d1, b2, d2] = EC_M[v];
  const blocks: number[][] = [];
  let k = 0;
  for (let i = 0; i < b1; i++, k += d1) blocks.push(data.slice(k, k + d1));
  for (let i = 0; i < b2; i++, k += d2) blocks.push(data.slice(k, k + d2));
  const ecs = blocks.map((b) => rsEncode(b, ec));
  const out: number[] = [];
  const maxD = Math.max(d1, d2);
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ec; i++) for (const e of ecs) out.push(e[i]);
  return out;
}

/* ───────── matritsa ───────── */

export type QrMatrix = { version: number; size: number; mask: number; modules: boolean[][] };

type Grid = { size: number; m: boolean[][]; fn: boolean[][] };

function newGrid(v: number): Grid {
  const size = 17 + 4 * v;
  return { size, m: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)), fn: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)) };
}
/** (x = ustun, y = qator). */
const setFn = (g: Grid, x: number, y: number, dark: boolean) => {
  g.m[y][x] = dark;
  g.fn[y][x] = true;
};

export function formatBits(mask: number): number {
  const data = (EC_BITS_M << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

export function versionBits(v: number): number {
  let rem = v;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (v << 12) | rem;
}

const bit = (x: number, i: number) => ((x >>> i) & 1) !== 0;

function drawFormat(g: Grid, mask: number) {
  const bits = formatBits(mask);
  const s = g.size;
  for (let i = 0; i <= 5; i++) setFn(g, 8, i, bit(bits, i));
  setFn(g, 8, 7, bit(bits, 6));
  setFn(g, 8, 8, bit(bits, 7));
  setFn(g, 7, 8, bit(bits, 8));
  for (let i = 9; i < 15; i++) setFn(g, 14 - i, 8, bit(bits, i));
  for (let i = 0; i < 8; i++) setFn(g, s - 1 - i, 8, bit(bits, i));
  for (let i = 8; i < 15; i++) setFn(g, 8, s - 15 + i, bit(bits, i));
  setFn(g, 8, s - 8, true); // qora modul
}

function drawFunctionPatterns(g: Grid, v: number) {
  const s = g.size;
  for (let i = 0; i < s; i++) {
    setFn(g, 6, i, i % 2 === 0);
    setFn(g, i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [s - 4, 3],
    [3, s - 4],
  ]) {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= s || y >= s) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        setFn(g, x, y, d !== 2 && d !== 4);
      }
  }
  const pos = ALIGN[v];
  const last = pos.length - 1;
  for (let i = 0; i < pos.length; i++)
    for (let j = 0; j < pos.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setFn(g, pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  drawFormat(g, 0); // joyni band qilish (keyin haqiqiy niqob bilan qayta chiziladi)
  if (v >= 7) {
    const bits = versionBits(v);
    for (let i = 0; i < 18; i++) {
      const a = s - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(g, a, b, bit(bits, i));
      setFn(g, b, a, bit(bits, i));
    }
  }
}

/** Funksional (ma'lumot emas) modullar xaritasi — dekoder/test uchun. */
export function functionMap(v: number): boolean[][] {
  const g = newGrid(v);
  drawFunctionPatterns(g, v);
  return g.fn;
}

function placeData(g: Grid, codewords: readonly number[], v: number) {
  const bits: boolean[] = [];
  for (const c of codewords) for (let i = 7; i >= 0; i--) bits.push(bit(c, i));
  for (let i = 0; i < REMAINDER_BITS[v]; i++) bits.push(false);
  let k = 0;
  const s = g.size;
  for (let right = s - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < s; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const up = ((right + 1) & 2) === 0;
        const y = up ? s - 1 - vert : vert;
        if (!g.fn[y][x] && k < bits.length) g.m[y][x] = bits[k++];
      }
  }
}

/** Niqob sharti (x = ustun, y = qator). */
export function maskBit(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

function applyMask(g: Grid, mask: number) {
  for (let y = 0; y < g.size; y++) for (let x = 0; x < g.size; x++) if (!g.fn[y][x] && maskBit(mask, x, y)) g.m[y][x] = !g.m[y][x];
}

/** ISO 18004 §7.8.3 jarima (N1=3, N2=3, N3=40, N4=10). */
export function penalty(m: boolean[][]): number {
  const s = m.length;
  let p = 0;
  const line = (get: (i: number) => boolean) => {
    let run = 1;
    for (let i = 1; i <= s; i++) {
      if (i < s && get(i) === get(i - 1)) run++;
      else {
        if (run >= 5) p += 3 + (run - 5);
        run = 1;
      }
    }
    // 1:1:3:1:1 finder'ga o'xshash naqsh (oldi yoki orqasida 4 oq modul)
    for (let i = 0; i + 10 < s; i++) {
      const w = Array.from({ length: 11 }, (_, k) => get(i + k));
      const a = [true, false, true, true, true, false, true, false, false, false, false];
      const b = [false, false, false, false, true, false, true, true, true, false, true];
      if (w.every((x, k) => x === a[k]) || w.every((x, k) => x === b[k])) p += 40;
    }
  };
  for (let y = 0; y < s; y++) line((i) => m[y][i]);
  for (let x = 0; x < s; x++) line((i) => m[i][x]);
  for (let y = 0; y + 1 < s; y++) for (let x = 0; x + 1 < s; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
  let dark = 0;
  for (const r of m) for (const c of r) if (c) dark++;
  const total = s * s;
  const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
  return p + Math.max(0, k) * 10;
}

/** Matn (UTF-8) → QR matritsa. `mask` berilmasa — eng kam jarimali. */
export function qrMatrix(text: string, opts: { mask?: number; minVersion?: number } = {}): QrMatrix {
  const bytes = utf8(text);
  const v = Math.max(pickVersion(bytes.length), Math.min(QR_MAX_VERSION, opts.minVersion ?? 1));
  const codewords = interleave(encodeData(bytes, v), v);
  const build = (mask: number): Grid => {
    const g = newGrid(v);
    drawFunctionPatterns(g, v);
    placeData(g, codewords, v);
    applyMask(g, mask);
    drawFormat(g, mask);
    return g;
  };
  let best: { g: Grid; mask: number; p: number } | null = null;
  for (const mask of opts.mask === undefined ? [0, 1, 2, 3, 4, 5, 6, 7] : [opts.mask]) {
    const g = build(mask);
    const p = penalty(g.m);
    if (!best || p < best.p) best = { g, mask, p };
  }
  return { version: v, size: best!.g.size, mask: best!.mask, modules: best!.g.m };
}

/** SVG `path` (har qora modul — 1×1 kvadrat, gorizontal yugurishlar birlashtirilgan), `margin` — sokin zona (≥ 4). */
export function qrSvgPath(q: QrMatrix, margin = 4): { d: string; viewBox: number } {
  const parts: string[] = [];
  for (let y = 0; y < q.size; y++) {
    let x = 0;
    while (x < q.size) {
      if (!q.modules[y][x]) {
        x++;
        continue;
      }
      let w = 1;
      while (x + w < q.size && q.modules[y][x + w]) w++;
      parts.push(`M${x + margin} ${y + margin}h${w}v1h-${w}z`);
      x += w;
    }
  }
  return { d: parts.join(""), viewBox: q.size + margin * 2 };
}
