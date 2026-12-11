/**
 * D-126: paketsiz QR generator (ISO 18004, bayt rejimi, EC M). Ma'lum vektorlar (Reed–Solomon, format/versiya BCH) va
 * mustaqil dekoder (format o'qish → niqobni olish → kodso'zlar → bloklarni ajratish → RS sindromlar = 0 → bayt rejimi).
 */
import { describe, expect, it } from "vitest";
import { dataCodewords, encodeData, formatBits, functionMap, gfMul, interleave, maskBit, pickVersion, qrMatrix, qrSvgPath, rsEncode, versionBits, type QrMatrix } from "@/server/visits/qr";

const EC_M: Record<number, [number, number, number, number, number]> = {
  1: [10, 1, 16, 0, 0], 2: [16, 1, 28, 0, 0], 3: [26, 1, 44, 0, 0], 4: [18, 2, 32, 0, 0], 5: [24, 2, 43, 0, 0],
  6: [16, 4, 27, 0, 0], 7: [18, 4, 31, 0, 0], 8: [22, 2, 38, 2, 39], 9: [22, 3, 36, 2, 37], 10: [26, 4, 43, 1, 44],
};

function alphaPow(i: number): number {
  let x = 1;
  for (let k = 0; k < i; k++) x = gfMul(x, 2);
  return x;
}

/** Mustaqil dekoder (faqat sinov uchun). */
function decode(q: QrMatrix): { text: string; mask: number } {
  const m = q.modules;
  const s = q.size;
  const v = (s - 17) / 4;
  const at = (x: number, y: number) => m[y][x];
  let raw = 0;
  const pos: [number, number][] = [];
  for (let i = 0; i <= 5; i++) pos.push([8, i]);
  pos.push([8, 7], [8, 8], [7, 8]);
  for (let i = 9; i < 15; i++) pos.push([14 - i, 8]);
  pos.forEach(([x, y], i) => {
    if (at(x, y)) raw |= 1 << i;
  });
  // ikkinchi nusxa bir xil bo'lishi kerak
  let raw2 = 0;
  for (let i = 0; i < 8; i++) if (at(s - 1 - i, 8)) raw2 |= 1 << i;
  for (let i = 8; i < 15; i++) if (at(8, s - 15 + i)) raw2 |= 1 << i;
  expect(raw2).toBe(raw);
  expect(at(8, s - 8)).toBe(true);
  const fmt = raw ^ 0x5412;
  const ec = fmt >>> 13;
  const mask = (fmt >>> 10) & 7;
  expect(ec).toBe(0); // M
  expect(formatBits(mask)).toBe(raw);
  if (v >= 7) {
    let vb = 0;
    for (let i = 0; i < 18; i++) if (at(s - 11 + (i % 3), Math.floor(i / 3))) vb |= 1 << i;
    expect(vb).toBe(versionBits(v));
  }
  const fn = functionMap(v);
  const bits: boolean[] = [];
  for (let right = s - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < s; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? s - 1 - vert : vert;
        if (!fn[y][x]) bits.push(at(x, y) !== maskBit(mask, x, y));
      }
  }
  const [ecn, b1, d1, b2, d2] = EC_M[v];
  const total = b1 * (d1 + ecn) + b2 * (d2 + ecn);
  const cw: number[] = [];
  for (let i = 0; i < total; i++) cw.push(bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | (b ? 1 : 0), 0));
  const sizes = [...Array(b1).fill(d1), ...Array(b2).fill(d2)] as number[];
  const blocks = sizes.map(() => [] as number[]);
  let k = 0;
  for (let i = 0; i < Math.max(d1, d2); i++) for (let b = 0; b < blocks.length; b++) if (i < sizes[b]) blocks[b].push(cw[k++]);
  const ecs = sizes.map(() => [] as number[]);
  for (let i = 0; i < ecn; i++) for (let b = 0; b < blocks.length; b++) ecs[b].push(cw[k++]);
  // RS sindromlari: c(αⁱ) = 0
  for (let b = 0; b < blocks.length; b++) {
    const poly = [...blocks[b], ...ecs[b]];
    for (let i = 0; i < ecn; i++) {
      const a = alphaPow(i);
      let acc = 0;
      for (const c of poly) acc = gfMul(acc, a) ^ c;
      expect(acc, `blok ${b} sindrom ${i}`).toBe(0);
    }
  }
  const data = blocks.flat();
  const dbits: number[] = [];
  for (const d of data) for (let i = 7; i >= 0; i--) dbits.push((d >>> i) & 1);
  let p = 0;
  const read = (n: number) => {
    let x = 0;
    for (let i = 0; i < n; i++) x = (x << 1) | dbits[p++];
    return x;
  };
  expect(read(4)).toBe(0b0100);
  const len = read(v <= 9 ? 8 : 16);
  const out: number[] = [];
  for (let i = 0; i < len; i++) out.push(read(8));
  return { text: new TextDecoder().decode(new Uint8Array(out)), mask };
}

describe("QR: Reed–Solomon va BCH vektorlari", () => {
  it("HELLO WORLD 1-M ma'lumot kodso'zlari → ma'lum EC (ISO/Thonky namunasi)", () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(rsEncode(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });
  it("format ma'lumoti (M, niqob 0–7)", () => {
    const want = ["101010000010010", "101000100100101", "101111001111100", "101101101001011", "100010111111001", "100000011001110", "100111110010111", "100101010100000"];
    for (let m = 0; m < 8; m++) expect(formatBits(m).toString(2).padStart(15, "0")).toBe(want[m]);
  });
  it("versiya ma'lumoti (v7, v10)", () => {
    expect(versionBits(7).toString(2).padStart(18, "0")).toBe("000111110010010100");
    expect(versionBits(10).toString(2).padStart(18, "0")).toBe("001010010011010011");
  });
  it("sig'im: v1-M 14 bayt, v10-M 213 bayt; katta → xato", () => {
    expect(pickVersion(14)).toBe(1);
    expect(pickVersion(15)).toBe(2);
    expect(pickVersion(213)).toBe(10);
    expect(() => pickVersion(214)).toThrow();
    expect(dataCodewords(10)).toBe(216);
  });
  it("to'ldirish 0xEC/0x11 va bloklar soni", () => {
    const d = encodeData([0x41], 1);
    expect(d.length).toBe(16);
    expect(d.slice(0, 3)).toEqual([0x40, 0x14, 0x10]);
    expect(d.slice(3, 6)).toEqual([0xec, 0x11, 0xec]);
    expect(interleave(encodeData([1, 2, 3], 8), 8).length).toBe(242);
  });
});

describe("QR: matritsa → mustaqil dekoder (round-trip)", () => {
  const samples = [
    "A",
    "http://127.0.0.1:3200/verify/act/AbCdEfGhIjKlMnOpQrStUv.0123456789abcdefABCD",
    "https://tyutor.example.uz/verify/act/" + "x".repeat(60),
    "O‘zbekiston — akt №2026/F01/0001",
    "z".repeat(200),
  ];
  for (const s of samples) {
    it(`${s.length} belgi`, () => {
      const q = qrMatrix(s);
      expect(q.size).toBe(17 + 4 * q.version);
      expect(decode(q).text).toBe(s);
    });
  }
  it("har bir niqob bilan dekodlanadi", () => {
    for (let mask = 0; mask < 8; mask++) {
      const q = qrMatrix("http://127.0.0.1:3200/verify/act/abc", { mask, minVersion: 7 });
      expect(q.mask).toBe(mask);
      expect(decode(q)).toEqual({ text: "http://127.0.0.1:3200/verify/act/abc", mask });
    }
  });
  it("finder naqshlari va SVG yo'li", () => {
    const q = qrMatrix("test");
    const s = q.size;
    for (const [x, y] of [[0, 0], [s - 7, 0], [0, s - 7]]) {
      expect(q.modules[y][x]).toBe(true);
      expect(q.modules[y + 1][x + 1]).toBe(false);
      expect(q.modules[y + 3][x + 3]).toBe(true);
    }
    const p = qrSvgPath(q);
    expect(p.viewBox).toBe(s + 8);
    expect(p.d.startsWith("M4 4h7")).toBe(true);
  });
});
