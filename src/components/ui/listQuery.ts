import type { SortState } from "./Table";

/*
 * Ro'yxat holati URL'da (UX §1.4, ARCHITECTURE §9.1): `?page=1&size=50&sort=-total&q=`.
 * Server sahifa `parseListQuery(searchParams)` → B3 servisiga; client `DataTable` (urlState) shu kalitlarni yozadi.
 * Sof funksiyalar (server/client). Saralash ustuni whitelist bilan tekshiriladi.
 */

export const PAGE_SIZES = [50, 100, 200] as const;
export const DEFAULT_PAGE_SIZE = 50;

export type ListQuery = { page: number; size: number; sort: SortState; q: string };
type Params = Record<string, string | string[] | undefined> | URLSearchParams;

function get(p: Params, k: string): string | undefined {
  if (p instanceof URLSearchParams) return p.get(k) ?? undefined;
  const v = p[k];
  return Array.isArray(v) ? v[0] : v;
}

export function parseSort(raw: string | undefined, allowed?: readonly string[]): SortState {
  if (!raw) return null;
  const first = raw.split(",")[0]?.trim() ?? "";
  const desc = first.startsWith("-");
  const id = desc ? first.slice(1) : first;
  if (!/^[A-Za-z][A-Za-z0-9_.]{0,63}$/.test(id)) return null;
  if (allowed && !allowed.includes(id)) return null;
  return { id, dir: desc ? "desc" : "asc" };
}

export const sortParam = (s: SortState): string | undefined => (s ? `${s.dir === "desc" ? "-" : ""}${s.id}` : undefined);

export function parseListQuery(
  p: Params,
  opts: { sortable?: readonly string[]; defaultSort?: SortState; sizes?: readonly number[]; defaultSize?: number } = {},
): ListQuery {
  const sizes = opts.sizes ?? PAGE_SIZES;
  const sizeRaw = Number(get(p, "size"));
  const size = sizes.includes(sizeRaw) ? sizeRaw : (opts.defaultSize ?? DEFAULT_PAGE_SIZE);
  const pageRaw = Number(get(p, "page"));
  const page = Number.isInteger(pageRaw) && pageRaw >= 1 && pageRaw <= 100_000 ? pageRaw : 1;
  const sortRaw = get(p, "sort");
  const sort = sortRaw !== undefined ? parseSort(sortRaw, opts.sortable) : (opts.defaultSort ?? null);
  const q = (get(p, "q") ?? "").trim().slice(0, 100);
  return { page, size, sort, q };
}

/** `pathname` + joriy query ustiga o'zgarish (undefined/"" → kalit o'chadi). `page=1` va standart `size` URL'ga yozilmaydi. */
export function withQuery(pathname: string, current: URLSearchParams | string, patch: Record<string, string | number | null | undefined>): string {
  const sp = new URLSearchParams(typeof current === "string" ? current : current.toString());
  for (const [k, v] of Object.entries(patch)) {
    if (v == null || v === "" || (k === "page" && Number(v) === 1) || (k === "size" && Number(v) === DEFAULT_PAGE_SIZE)) sp.delete(k);
    else sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `${pathname}?${s}` : pathname;
}
