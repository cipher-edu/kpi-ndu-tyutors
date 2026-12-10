/**
 * B3 · Ro'yxat so'rovi (§9.1): `?page=1&size=50&sort=-total,fullName&q=&filter[facultyId]=a,b&format=csv`.
 * `size ≤ 200`; sort/filter faqat whitelist'dagi maydonlar; noto'g'ri parametr → 400 VALIDATION.
 */
import { ValidationError } from "./errors";

export type SortSpec = { field: string; dir: "asc" | "desc" };

export type ListQuery = {
  page: number;
  size: number;
  sort: SortSpec[];
  q?: string;
  /** `filter[key]=a,b` → `{ key: ["a","b"] }` (vergul — "istalgani"). */
  filter: Record<string, string[]>;
  format: "json" | "csv";
};

export type ListQueryOptions = {
  /** Saralash mumkin bo'lgan API maydonlari (masalan `["total","fullName"]`). */
  sortable: readonly string[];
  /** `filter[...]` mumkin bo'lgan API maydonlari. */
  filterable?: readonly string[];
  /** Standart saralash, masalan `"-total"`. */
  defaultSort?: string;
  defaultSize?: number;
  maxSize?: number;
  /** `?format=csv` ruxsat (`export.excel` flagi servisda tekshiriladi). */
  allowCsv?: boolean;
};

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;
const MAX_PAGE = 100_000;
const MAX_Q = 100;
const MAX_FILTER_VALUE = 500;
const MAX_FILTER_ITEMS = 50;
const MAX_SORT_FIELDS = 3;

function bad(field: string, msg: string): ValidationError {
  return new ValidationError("So'rov parametri noto'g'ri", { [field]: msg });
}

function int(raw: string | null, name: string, def: number, min: number, max: number): number {
  if (raw === null || raw === "") return def;
  if (!/^\d{1,9}$/.test(raw)) throw bad(name, "Butun son bo'lishi kerak");
  const n = Number(raw);
  if (n < min) throw bad(name, `Kamida ${min}`);
  return Math.min(n, max);
}

export function parseSort(raw: string | null | undefined, sortable: readonly string[]): SortSpec[] {
  if (!raw) return [];
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length > MAX_SORT_FIELDS) throw bad("sort", `Ko'pi bilan ${MAX_SORT_FIELDS} ta maydon`);
  const seen = new Set<string>();
  return parts.map((p) => {
    const desc = p.startsWith("-");
    const field = desc || p.startsWith("+") ? p.slice(1) : p;
    if (!sortable.includes(field)) throw bad("sort", `Ruxsat etilmagan maydon: ${field.slice(0, 40)}`);
    if (seen.has(field)) throw bad("sort", `Takrorlangan maydon: ${field}`);
    seen.add(field);
    return { field, dir: desc ? "desc" : "asc" } satisfies SortSpec;
  });
}

/** `URLSearchParams` (Route Handler) yoki oddiy obyekt (Server Action) dan ro'yxat so'rovini o'qiydi. */
export function parseListQuery(input: URLSearchParams | Record<string, string | undefined>, opts: ListQueryOptions): ListQuery {
  const sp =
    input instanceof URLSearchParams
      ? input
      : new URLSearchParams(Object.entries(input).filter((e): e is [string, string] => typeof e[1] === "string"));
  const maxSize = Math.min(opts.maxSize ?? MAX_PAGE_SIZE, MAX_PAGE_SIZE);
  const page = int(sp.get("page"), "page", 1, 1, MAX_PAGE);
  const size = int(sp.get("size"), "size", Math.min(opts.defaultSize ?? DEFAULT_PAGE_SIZE, maxSize), 1, maxSize);
  const sort = parseSort(sp.get("sort") ?? opts.defaultSort, opts.sortable);

  const qRaw = sp.get("q")?.trim();
  const q = qRaw ? qRaw.slice(0, MAX_Q) : undefined;

  const filter: Record<string, string[]> = {};
  const filterable = opts.filterable ?? [];
  for (const [key, value] of sp) {
    const m = /^filter\[([A-Za-z0-9_.]{1,40})\]$/.exec(key);
    if (!m) {
      if (key.startsWith("filter")) throw bad(key.slice(0, 60), "Filtr formati: filter[maydon]=qiymat");
      continue;
    }
    const field = m[1];
    if (!filterable.includes(field)) throw bad(`filter.${field}`, "Bu maydon bo'yicha filtr yo'q");
    if (value.length > MAX_FILTER_VALUE) throw bad(`filter.${field}`, "Juda uzun");
    const values = value
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    if (values.length > MAX_FILTER_ITEMS) throw bad(`filter.${field}`, `Ko'pi bilan ${MAX_FILTER_ITEMS} ta qiymat`);
    if (values.length) filter[field] = [...(filter[field] ?? []), ...values];
  }

  const fmt = sp.get("format");
  let format: ListQuery["format"] = "json";
  if (fmt) {
    if (fmt === "csv" && opts.allowCsv) format = "csv";
    else if (fmt !== "json") throw bad("format", "Ruxsat etilmagan format");
  }

  return { page, size, sort, q, filter, format };
}

/** Sahifalash uchun offset. */
export function offsetOf(q: Pick<ListQuery, "page" | "size">): number {
  return (q.page - 1) * q.size;
}

/** Foydalanuvchi matnini `ILIKE '%...%'` ichida xavfsiz ishlatish. */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
