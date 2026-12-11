import Link from "next/link";
import { Card, Icon, buttonClasses, cn, controlClasses, formatNumber, formatPercent, StatCard } from "@/components/ui";
import { hrefWith, one, type SearchParams } from "@/components/tutors/list";
import type { RbacContext } from "@/server/rbac";
import { hasPermission } from "@/server/rbac";
import { isFeatureEnabled } from "@/server/settings";
import { getContractDebt, type ContractDebtDto, type DebtAgg } from "@/server/finance/contract-debt";
import { NotSynced } from "./NotSynced";

/*
 * D-130: "Kontrakt qarzdorligi" bo'limi (Dashboard → Umumiy). Real `student_contracts` (HEMIS contract-list) — demo yo'q.
 * Kartalar (jami summa / to'langan / qarz / qarzdorlar / to'lov %), fakultetlar va kurslar kesimi (JAMI qatori bilan,
 * URL orqali saralash: `dfs`, `dks`), fakultet × kurs issiqlik matritsasi. Qator → /students?…&contract=debt.
 * Scope — `dashboard.read` (dekan — o'z fakulteti); tyutor bu sahifaga kirmaydi (→ /me).
 */

const COLS = ["name", "students", "debtors", "amount", "paid", "debt", "paidPct", "share"] as const;
type ColId = (typeof COLS)[number];
const HEAD: Record<ColId, string> = {
  name: "",
  students: "Talabalar (kontraktli)",
  debtors: "Qarzdorlar",
  amount: "Kontrakt summasi",
  paid: "To'langan",
  debt: "Qarz",
  paidPct: "To'lov %",
  share: "Ulush (jami qarzdan)",
};

const som = (v: number) => formatNumber(Math.round(v));
/** Matritsa katagi uchun qisqa: 1 234 567 890 → "1 234,6 mln". */
const mln = (v: number) => (v >= 1e6 ? `${formatNumber(v / 1e6, { maximumFractionDigits: 1 })} mln` : formatNumber(Math.round(v)));

type Sort = { id: ColId; dir: "asc" | "desc" } | null;
function parseSort(raw: string | undefined): Sort {
  if (!raw) return null;
  const desc = raw.startsWith("-");
  const id = (desc ? raw.slice(1) : raw) as ColId;
  return (COLS as readonly string[]).includes(id) ? { id, dir: desc ? "desc" : "asc" } : null;
}
const sortStr = (s: Sort) => (s ? `${s.dir === "desc" ? "-" : ""}${s.id}` : "");

function sortRows<T extends DebtAgg & { name: string }>(rows: T[], s: Sort): T[] {
  if (!s) return rows;
  const k = s.id;
  const m = s.dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    if (k === "name") return m * a.name.localeCompare(b.name, "uz", { numeric: true });
    const x = a[k] ?? -1;
    const y = b[k] ?? -1;
    return m * (x - y) || a.name.localeCompare(b.name, "uz");
  });
}

function pctTone(p: number | null): string {
  if (p == null) return "text-subtle";
  if (p < 50) return "text-danger font-semibold";
  if (p < 75) return "text-warning font-medium";
  return "text-success";
}

function cellOf(id: ColId, r: DebtAgg): React.ReactNode {
  switch (id) {
    case "students":
      return formatNumber(r.students);
    case "debtors":
      return (
        <>
          {formatNumber(r.debtors)}
          <span className="block text-2xs text-muted">{formatPercent(r.debtorPct)}</span>
        </>
      );
    case "amount":
      return som(r.amount);
    case "paid":
      return som(r.paid);
    case "debt":
      return <span className={r.debt > 0 ? "font-semibold text-danger" : "text-success"}>{som(r.debt)}</span>;
    case "paidPct":
      return (
        <span className="inline-flex flex-col items-end gap-1">
          <span className={pctTone(r.paidPct)}>{formatPercent(r.paidPct)}</span>
          <span className="relative block h-1 w-14 rounded-full bg-sunken" aria-hidden>
            <span className="absolute inset-y-0 left-0 rounded-full bg-success" style={{ width: `${Math.min(100, r.paidPct ?? 0)}%` }} />
          </span>
        </span>
      );
    case "share":
      return formatPercent(r.share);
    default:
      return null;
  }
}

type Row = DebtAgg & { id: string; name: string; href: string };

function DebtTable({ caption, nameHeader, rows, total, sortKey, defaultSort, sp, path, testId }: { caption: string; nameHeader: string; rows: Row[]; total: DebtAgg; sortKey: string; defaultSort?: string; sp: SearchParams; path: string; testId: string }) {
  const cur = parseSort(one(sp, sortKey) ?? defaultSort);
  const sorted = sortRows(rows, cur);
  const next = (id: ColId): string => {
    // Raqamli ustun — avval kamayish (eng katta qarz tepada), keyin o'sish, keyin standart.
    const first: "asc" | "desc" = id === "name" ? "asc" : "desc";
    if (!cur || cur.id !== id) return sortStr({ id, dir: first });
    if (cur.dir === first) return sortStr({ id, dir: first === "asc" ? "desc" : "asc" });
    return defaultSort && sortStr(cur) !== defaultSort ? "" : sortStr({ id, dir: first });
  };
  const th = "px-3 py-2 text-xs font-medium text-muted whitespace-nowrap";
  return (
    <div className="-mx-1 overflow-x-auto px-1" data-testid={testId}>
      <table className="w-full min-w-[860px] border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line">
            {COLS.map((id) => {
              const active = cur?.id === id;
              return (
                <th key={id} scope="col" aria-sort={active ? (cur!.dir === "asc" ? "ascending" : "descending") : "none"} className={cn(th, id === "name" ? "min-w-[200px] text-left" : "text-right")}>
                  <Link href={hrefWith(path, sp, { [sortKey]: next(id) || undefined })} scroll={false} className={cn("inline-flex items-center gap-1 hover:text-fg", active && "text-fg")}>
                    {id === "name" ? nameHeader : HEAD[id]}
                    <Icon name={active ? (cur!.dir === "asc" ? "arrowUp" : "arrowDown") : "chevronsUpDown"} size={12} className={active ? undefined : "opacity-30"} />
                  </Link>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.id} className="border-b border-line-subtle hover:bg-sunken/60">
              {COLS.map((id, i) => (
                <td key={id} className={cn("p-0", id === "name" ? "text-left" : "te-num text-right")}>
                  <Link href={r.href} tabIndex={i === 0 ? undefined : -1} className={cn("block px-3 py-2", i === 0 && "font-medium text-fg hover:text-primary hover:underline")} title={i === 0 ? "Qarzdor talabalar ro'yxati" : undefined}>
                    {id === "name" ? r.name : cellOf(id, r)}
                  </Link>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-line bg-sunken/50 font-semibold" data-testid={`${testId}-total`}>
            {COLS.map((id) => (
              <td key={id} className={cn("px-3 py-2", id === "name" ? "text-left" : "te-num text-right")}>
                {id === "name" ? "JAMI" : cellOf(id, total)}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Matrix({ d, studentsHref }: { d: ContractDebtDto; studentsHref: (p: Record<string, string | undefined>) => string }) {
  if (d.faculties.length < 2 && d.courses.length < 2) return null;
  const cell = new Map(d.matrix.map((c) => [`${c.facultyId ?? ""}|${c.courseKey}`, c]));
  const max = Math.max(1, ...d.matrix.map((c) => c.debt));
  return (
    <div className="-mx-1 overflow-x-auto px-1" data-testid="contract-debt-matrix">
      <table className="w-full min-w-[720px] border-separate border-spacing-0.5 text-xs">
        <caption className="sr-only">Fakultet × kurs: kontrakt qarzi (so&apos;m)</caption>
        <thead>
          <tr>
            <th scope="col" className="px-2 py-1.5 text-left font-medium text-muted">Fakultet</th>
            {d.courses.map((c) => (
              <th key={c.key} scope="col" className="px-2 py-1.5 text-right font-medium whitespace-nowrap text-muted">
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {d.faculties.map((f) => (
            <tr key={f.facultyId ?? "none"}>
              <th scope="row" className="max-w-[260px] truncate px-2 py-1.5 text-left font-normal text-fg" title={f.name}>
                {f.name}
              </th>
              {d.courses.map((c) => {
                const x = cell.get(`${f.facultyId ?? ""}|${c.key}`);
                if (!x) return <td key={c.key} className="rounded bg-sunken/40 px-2 py-1.5 text-right text-subtle">—</td>;
                const a = x.debt > 0 ? 8 + Math.round((x.debt / max) * 72) : 0;
                return (
                  <td key={c.key} className="te-num rounded p-0 text-right" style={{ background: `color-mix(in oklab, var(--color-danger) ${a}%, transparent)` }}>
                    <Link
                      href={studentsHref({ faculty: f.facultyId ?? undefined, course: c.level ?? undefined, etype: c.etype ?? undefined })}
                      className={cn("block px-2 py-1.5 whitespace-nowrap hover:underline", a > 50 ? "font-semibold text-white" : "text-fg")}
                      title={`${f.name} · ${c.name}: ${som(x.debt)} so'm qarz, ${formatNumber(x.debtors)} / ${formatNumber(x.students)} talaba`}
                    >
                      {mln(x.debt)}
                    </Link>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-2xs text-subtle">Katak — qarz summasi (mln so&apos;m); rang qanchalik to&apos;q bo&apos;lsa, qarz shuncha katta. Katakni bosing — qarzdor talabalar.</p>
    </div>
  );
}

/** Dashboard "Umumiy" — kontrakt qarzdorligi bo'limi. `faculty`/`course` — dashboard filtrlari (dekan — qulflangan fakultet). */
export async function ContractDebtSection({ ctx, sp, facultyId, course, canSync }: { ctx: RbacContext; sp: SearchParams; facultyId?: string; course?: string; canSync: boolean }) {
  const yearRaw = one(sp, "cyear");
  const [d, exportOn] = await Promise.all([
    getContractDebt(ctx, "dashboard.read", { facultyId, course, year: yearRaw }).catch(() => undefined),
    hasPermission(ctx, "reports.export") ? isFeatureEnabled("export.excel").catch(() => false) : Promise.resolve(false),
  ]);
  const path = "/dashboard/overview";
  const title = "Kontrakt qarzdorligi";

  if (d === undefined)
    return (
      <Card title={title} headingLevel={2}>
        <p className="text-sm text-danger">Kontrakt qarzdorligini yuklab bo&apos;lmadi. Sahifani yangilang.</p>
      </Card>
    );
  if (d === null || d.total.students === 0)
    return (
      <div data-testid="contract-debt-empty">
        <Card title={title} headingLevel={2}>
          <NotSynced
            reason="not_synced"
            title={d === null ? "Kontrakt ma'lumoti sinxronlanmagan" : "Tanlangan doirada kontrakt ma'lumoti yo'q"}
            canSync={d === null && canSync}
          />
        </Card>
      </div>
    );

  const yearParam = d.years.length > 1 ? d.year : undefined;
  const studentsHref = (p: Record<string, string | undefined>) =>
    hrefWith("/students", {}, { faculty: facultyId, course, ...p, contract: "debt", cyear: d.year, sort: "contract_debt_desc" });
  const exportHref = `/api/v1/reports/contract_debt/export?${new URLSearchParams(
    Object.entries({ type: "contract_debt", format: "xlsx", faculty: facultyId, course, cyear: d.year }).filter((e): e is [string, string] => !!e[1]),
  )}`;
  const t = d.total;
  const big = (v: string) => <span className="text-xl 2xl:text-2xl">{v}</span>;

  const facRows: Row[] = d.faculties.map((f) => ({ ...f, id: f.facultyId ?? "none", href: studentsHref({ faculty: f.facultyId ?? undefined }) }));
  const courseRows: Row[] = d.courses.map((c) => ({ ...c, id: c.key, href: studentsHref({ course: c.level ?? undefined, etype: c.etype ?? undefined }) }));
  const sel = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");
  const keep = Object.entries(sp).flatMap(([k, v]) => (k !== "cyear" && typeof v === "string" && v ? [[k, v] as const] : []));

  return (
    <section className="flex flex-col gap-4" aria-labelledby="contract-debt-title" data-testid="contract-debt">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="contract-debt-title" className="text-lg font-semibold text-fg">
            {title}
          </h2>
          <p className="text-sm text-muted">
            <span className="font-medium text-fg" data-testid="contract-debt-year">
              {d.yearLabel} o&apos;quv yili
            </span>{" "}
            kontraktlari · HEMIS contract-list · qarz = summa − to&apos;langan (faol talabalar)
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <form method="get" action={path} className="flex items-end gap-2">
            {keep.map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            <label className="flex flex-col gap-1 text-xs text-muted">
              O&apos;quv yili
              <select name="cyear" defaultValue={d.year} className={sel} aria-label="Kontrakt o'quv yili">
                {d.years.map((y) => (
                  <option key={y.value} value={y.value}>
                    {y.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={buttonClasses({ variant: "secondary", size: "sm" })}>
              Ko&apos;rsatish
            </button>
          </form>
          {exportOn ? (
            <a href={exportHref} download className={buttonClasses({ variant: "secondary", size: "sm" })} data-testid="contract-debt-export">
              <Icon name="download" size={16} />
              Excel
            </a>
          ) : null}
          {hasPermission(ctx, "reports.export") ? (
            <Link href={`/reports?type=contract_debt${facultyId ? `&faculty=${facultyId}` : ""}${yearParam ? `&cyear=${yearParam}` : ""}`} className="pb-2 text-sm font-medium text-primary hover:underline">
              Hisobot
            </Link>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5" data-testid="contract-debt-cards">
        <StatCard label="Jami kontrakt summasi" value={big(som(t.amount))} unit="so'm" icon="fileText" tone="primary" split={[{ label: "Kontraktli talabalar", value: formatNumber(t.students) }]} />
        <StatCard label="Jami to'langan" value={big(som(t.paid))} unit="so'm" icon="check" tone="success" />
        <StatCard label="Jami qarz" value={big(som(t.debt))} unit="so'm" icon="alert" tone="danger" href={studentsHref({})} />
        <StatCard
          label="Qarzdor talabalar"
          value={big(formatNumber(t.debtors))}
          icon="users"
          tone="warning"
          split={[{ label: "Ulushi", value: formatPercent(t.debtorPct) }]}
          href={studentsHref({})}
        />
        <StatCard label="To'lov foizi" value={big(formatPercent(t.paidPct))} icon="star" tone={t.paidPct != null && t.paidPct >= 75 ? "success" : t.paidPct != null && t.paidPct >= 50 ? "warning" : "danger"} split={[{ label: "To'lanmagan", value: formatPercent(t.paidPct == null ? null : Math.round((100 - t.paidPct) * 10) / 10) }]} />
      </div>

      <Card title="Fakultetlar kesimida" subtitle="Summalar so'mda · qatorni bosing — shu fakultetning qarzdor talabalari" headingLevel={3}>
        <DebtTable caption="Kontrakt qarzdorligi — fakultetlar kesimi" nameHeader="Fakultet" rows={facRows} total={t} sortKey="dfs" defaultSort="-debt" sp={sp} path={path} testId="contract-debt-faculties" />
      </Card>
      <Card title="Kurslar kesimida" subtitle="Ta'lim turi (bakalavr / magistratura) va kurs bo'yicha · qatorni bosing — qarzdorlar" headingLevel={3}>
        <DebtTable caption="Kontrakt qarzdorligi — kurslar kesimi" nameHeader="Kurs" rows={courseRows} total={t} sortKey="dks" sp={sp} path={path} testId="contract-debt-courses" />
      </Card>
      {d.faculties.length > 1 && d.courses.length > 1 ? (
        <Card title="Fakultet × kurs: qarz summasi" subtitle="Issiqlik xaritasi" headingLevel={3}>
          <Matrix d={d} studentsHref={studentsHref} />
        </Card>
      ) : null}
    </section>
  );
}
