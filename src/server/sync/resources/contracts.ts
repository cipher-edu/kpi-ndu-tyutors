/**
 * B1 — E13 `contract-list?_education_year=<yil>` → `student_contracts` (SOURCE-MAP §1(4)).
 *
 * `_data` maydon nomlari OpenAPI'da yozilmagan (`_data: [{attribute}]`, `attributes` = kalit → yorliq). Shu sabab:
 *  - `_data` umumiy tahlil qilinadi (obyekt yoki `[{attribute|key|name, value}]` massivi) → faqat summa / to'langan / qarz /
 *    `_contract_type` RAQAM va KOD sifatida olinadi; boshqa qiymatlar (F.I.O., pasport, manzil) o'qilmaydi va saqlanmaydi;
 *  - 1-sahifada birorta summa topilmasa — sinxron TO'XTAYDI (keyingi sahifalar so'ralmaydi), run `partial`,
 *    `note = contract_fields_unmapped:<kalit nomlari>` (faqat KALIT nomlari, qiymatsiz — Q-19(b)). Mapping keyin kengaytiriladi.
 * Idempotent: `ON CONFLICT (hemis_id)`.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { studentContracts } from "../../../db/schema/academic";
import { excludedSet, forEachPage, parseItems, writePage, type SyncCtx } from "../engine";
import { contractItem } from "../schemas";
import { hemisTime } from "../util";
import { educationYearCode, numOrNull, optionalEndpoint, relinkStudents, studentIndex } from "./_common";

export const CONTRACT_KEYS = ["studentHemisId", "studentId", "educationYear", "contractTypeCode", "amount", "paid", "debt", "hemisUpdatedAt", "syncedAt"] as const;

const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");
const AMOUNT = ["contractsum", "contractsumma", "contractsum", "contractamount", "summa", "amount", "totalsumma", "totalsum", "sum", "edusumma", "contractprice"].map(norm);
const PAID = ["paidsumma", "paidsum", "paidamount", "paid", "paymentsumma", "paymentsum", "payment", "tolangan", "tolanganSumma", "paysumma"].map(norm);
// HEMIS real kalitlari (2026-12-11 probe, faqat nomlar): contractSum, paidAmount, endRestDebetAmount, eduContractTypeCode
const DEBT = ["endrestdebetamount", "debtsumma", "debtsum", "debtamount", "debt", "qarz", "qarzdorlik", "remain", "remaining", "remainsumma"].map(norm);
const TYPE = ["educontracttypecode", "contracttypecode", "contracttype", "contracttypecode", "type"].map(norm);

/** `_data` → { normallashgan kalit → qiymat }. Kalit nomlari alohida (probe uchun). */
export function flattenContractData(data: unknown): { values: Map<string, unknown>; keys: string[] } {
  const values = new Map<string, unknown>();
  const keys: string[] = [];
  const put = (k: unknown, v: unknown) => {
    if (typeof k !== "string" || !k) return;
    keys.push(k.slice(0, 40));
    values.set(norm(k), v);
  };
  if (Array.isArray(data)) {
    for (const el of data) {
      if (!el || typeof el !== "object") continue;
      const o = el as Record<string, unknown>;
      const name = o.attribute ?? o.key ?? o.name ?? o.code;
      if (typeof name === "string" && "value" in o) put(name, o.value);
      else for (const [k, v] of Object.entries(o)) put(k, v);
    }
  } else if (data && typeof data === "object") {
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) put(k, v);
  }
  return { values, keys };
}

function pick(values: Map<string, unknown>, names: string[]): unknown {
  for (const n of names) if (values.has(n)) return values.get(n);
  return undefined;
}

/** Kod qiymati: `{code}` yoki "001" — faqat qisqa kod (matn/nom saqlanmaydi). */
function typeCode(v: unknown): string | null {
  const raw = v && typeof v === "object" ? (v as { code?: unknown }).code : v;
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  return /^[0-9A-Za-z_-]{1,8}$/.test(s) ? s : null;
}

export function mapContract(data: unknown): { amount: number | null; paid: number | null; debt: number | null; type: string | null; keys: string[] } {
  const { values, keys } = flattenContractData(data);
  const amount = numOrNull(pick(values, AMOUNT));
  const paid = numOrNull(pick(values, PAID));
  let debt = numOrNull(pick(values, DEBT));
  if (debt === null && amount !== null && paid !== null) debt = Math.max(0, Math.round((amount - paid) * 100) / 100);
  return { amount, paid, debt, type: typeCode(pick(values, TYPE)), keys };
}

export async function syncContracts(ctx: SyncCtx, p: { now: Date }): Promise<{ partial: boolean; note?: string }> {
  const year = educationYearCode(p.now);
  const idx = await studentIndex(ctx.db);
  let unmapped: string[] | null = null;
  let withAmount = 0;
  let withType = 0;
  const seenKeys = new Set<string>();
  const r = await optionalEndpoint(
    () =>
      forEachPage(ctx, "contract-list", { _education_year: year }, async (items, page) => {
        const parsed = await parseItems(ctx, contractItem, items, page);
        const now = new Date();
        const keySet = seenKeys;
        const rows = parsed.map(({ item }) => {
          const m = mapContract(item._data);
          m.keys.forEach((k) => keySet.add(k));
          if (m.amount !== null) withAmount++;
          if (m.type !== null) withType++;
          return {
            hemisId: item.id,
            studentHemisId: item._student,
            studentId: idx.get(item._student) ?? null,
            educationYear: item._education_year === null || item._education_year === undefined ? year : String(item._education_year),
            contractTypeCode: m.type,
            amount: m.amount,
            paid: m.paid,
            debt: m.debt,
            hemisUpdatedAt: hemisTime(item.updated_at),
            syncedAt: now,
          };
        });
        if (page === 1 && parsed.length > 0 && withAmount === 0) {
          // probe: summa topilmadi — qiymatlarni yozmaymiz, faqat kalit nomlarini qaytaramiz
          unmapped = [...keySet].sort().slice(0, 40);
          return false;
        }
        await writePage(ctx, page, rows, async (tx, rs) => {
          await tx.insert(studentContracts).values(rs).onConflictDoUpdate({ target: studentContracts.hemisId, set: { ...excludedSet(studentContracts, CONTRACT_KEYS), updatedAt: sql`now()` } });
        });
        return true;
      }),
    "endpoint_unavailable",
  );
  if (!r.ok) return { partial: true, note: r.note };
  if (unmapped) return { partial: true, note: `contract_fields_unmapped:${(unmapped as string[]).join("|") || "none"}` };
  await relinkStudents(ctx.db, studentContracts);
  // mapping tekshiruvi uchun `_data` KALIT nomlari (qiymatsiz) — tur kodi topilmasa yoki doim
  const keys = [...seenKeys].sort().slice(0, 40).join("|");
  return { partial: false, note: `year:${year}${withType ? "" : ",type_unmapped"},keys:${keys}` };
}
