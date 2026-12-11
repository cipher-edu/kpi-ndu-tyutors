import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, ButtonLink, Card, EmptyState, PageHeader, StatCard, Table, controlClasses, cn, formatDate, formatDateTime, type Column, type Tone } from "@/components/ui";
import { FlagDecisionForm, ProposeFlagForm } from "@/components/kpi/pages/FlagForms";
import { UrlDrawer } from "@/components/kpi/pages/UrlDrawer";
import { Forbidden, KpiNotConfigured, PeriodMeta, href, one, type SP } from "@/components/kpi/pages/common";
import { hasPermission, requirePageUser } from "@/server/auth";
import { PERIOD_STATUS } from "@/components/kpi-admin/period-status";
import type { KpiPeriodStatus } from "@/db/schema/kpi";
import { FLAG_LABELS, WINNER_LEVELS, listFlags, tutorStudentsForFlag, type FlagDto, type FlagUiKind } from "@/server/kpi";
import { decideFlagAction, proposeFlagAction } from "./actions";

export const metadata: Metadata = { title: "Modifikator flaglari" };
export const dynamic = "force-dynamic";

const STATUS_TONE: Record<string, Tone> = { proposed: "warning", confirmed: "success", revoked: "neutral" };
const KINDS: FlagUiKind[] = ["false_data", "student_winner", "over_norm"];

/**
 * `/kpi/review/flags` (NORMATIVE-SPEC §5) — modifikator flaglari: taklif (komissiya, `kpi.flags.propose`) → tasdiq (rais,
 * `kpi.flags.confirm`, komissiya qarori № majburiy) yoki bekor (sabab). Tasdiq/bekor → tyutor natijasi qayta hisoblanadi.
 */
export default async function FlagsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/kpi/review/flags");
  const sp = await searchParams;
  const status = one(sp, "status") ?? null;
  const kindF = one(sp, "kind") ?? null;
  const q = one(sp, "q") ?? null;
  const flagId = one(sp, "flag");
  const newKind = one(sp, "new") as FlagUiKind | undefined;
  const tutorParam = one(sp, "tutor") ?? null;
  const data = await listFlags(ctx, { periodId: one(sp, "periodId"), status, kind: kindF, q });

  if (data.state === "forbidden") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Modifikator flaglari" />
        <Forbidden text="Flaglarni Ishchi komissiya a'zolari taklif qiladi, komissiya raisi tasdiqlaydi." />
      </div>
    );
  }
  if (data.state === "not_configured") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Modifikator flaglari" meta={<PeriodMeta periods={data.periods} period={data.period} basePath="/kpi/review/flags" />} />
        <KpiNotConfigured reason={data.reason} message={data.message} canManage={{ models: hasPermission(ctx, "kpi.models.manage"), periods: hasPermission(ctx, "kpi.periods.manage") }} />
      </div>
    );
  }

  const { period, flags, counts } = data;
  const keep = { periodId: period.id, status: status ?? undefined, kind: kindF ?? undefined, q: q ?? undefined };
  const selected = flagId ? data.all.find((f) => f.id === flagId) : undefined;
  const proposing = newKind && KINDS.includes(newKind) && data.canPropose && data.editable ? newKind : null;
  const students = proposing === "student_winner" && tutorParam ? await tutorStudentsForFlag(ctx, period.id, tutorParam).catch(() => []) : null;
  const sel = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");

  const cols: Column<FlagDto>[] = [
    {
      id: "tutor",
      header: "Tyutor",
      sticky: "start",
      minWidth: 220,
      cell: (f) => (
        <div className="flex min-w-0 flex-col">
          <Link href={href("/kpi/review/flags", { ...keep, flag: f.id })} scroll={false} className="truncate font-medium text-fg hover:text-primary hover:underline">
            {f.tutorName}
          </Link>
          <span className="truncate text-2xs text-muted">{f.facultyName ?? "—"}</span>
        </div>
      ),
    },
    {
      id: "flag",
      header: "Flag",
      minWidth: 220,
      cell: (f) => (
        <span className="flex flex-col">
          <span>{f.flagLabel}</span>
          <span className="text-2xs text-muted">
            {f.effect} · {FLAG_LABELS[f.flag]?.basis}
          </span>
        </span>
      ),
    },
    {
      id: "det",
      header: "Tafsilot",
      minWidth: 220,
      cell: (f) =>
        f.flag === "student_winner" ? (
          <span className="flex flex-col text-xs">
            <span className="text-fg">{f.details.studentName ?? "—"}</span>
            <span className="text-muted">
              {WINNER_LEVELS[f.details.level ?? ""] ?? f.details.level} · {f.details.event} · {f.details.place} · {f.details.wonOn ? formatDate(f.details.wonOn) : ""}
            </span>
          </span>
        ) : f.flag === "over_norm" ? (
          <span className="te-num text-xs">
            {f.details.studentCount} talaba (me&apos;yor {f.details.normMax})
          </span>
        ) : (
          <span className="line-clamp-2 text-xs text-muted" title={f.note ?? undefined}>
            {f.note ?? "—"}
          </span>
        ),
    },
    {
      id: "ev",
      header: "Dalil",
      cell: (f) =>
        f.evidenceUrl ? (
          <a href={f.evidenceUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-xs text-link hover:underline">
            Havola
          </a>
        ) : (
          <span className="text-subtle">—</span>
        ),
    },
    { id: "st", header: "Holat", cell: (f) => <Badge size="sm" dot tone={STATUS_TONE[f.status] ?? "neutral"}>{f.statusLabel}</Badge> },
    { id: "dec", header: "Komissiya qarori", cell: (f) => (f.decisionRef ? <span className="text-xs">{f.decisionRef}</span> : <span className="text-subtle">—</span>) },
    { id: "who", header: "Taklif qildi", cell: (f) => <span className="text-xs">{f.proposedByName ?? "—"}</span> },
    { id: "at", header: "Yangilangan", cell: (f) => <span className="te-num text-xs">{formatDateTime(f.updatedAt)}</span> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Modifikator flaglari"
        description="501-son buyruq §10–§12: asossiz/soxta ma'lumot (−10%), g'olib talaba (+15), me'yordan ortiq talaba (+10%). Faqat komissiya qarori bilan tasdiqlangan flag natijaga ta'sir qiladi."
        meta={<PeriodMeta periods={data.periods} period={period} basePath="/kpi/review/flags" />}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <Link href={href("/kpi/review", { periodId: period.id })} className="text-sm text-link hover:underline">
              ← Tasdiqlash navbati
            </Link>
            {data.canPropose && data.editable
              ? KINDS.filter((k) => data.modifiers[k]).map((k) => (
                  <ButtonLink key={k} href={href("/kpi/review/flags", { ...keep, new: k })} variant={k === "false_data" ? "secondary" : "primary"} iconLeft="plus" size="sm">
                    {k === "false_data" ? "Soxta ma'lumot" : k === "student_winner" ? "G'olib talaba" : "Me'yordan ortiq"}
                  </ButtonLink>
                ))
              : null}
          </span>
        }
      />
      {!data.editable ? <Alert tone="neutral">Davr holati “{PERIOD_STATUS[period.status as KpiPeriodStatus]?.label ?? period.status}” — flaglarni faqat ochiq yoki ko&apos;rib chiqish bosqichida o&apos;zgartirish mumkin.</Alert> : null}
      {!data.canConfirm ? <Alert tone="info">Siz flag taklif qilasiz; tasdiqlash yoki bekor qilish — komissiya raisi vakolati.</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Taklif (tasdiq kutilmoqda)" value={String(counts.proposed)} icon="inbox" tone="warning" href={href("/kpi/review/flags", { periodId: period.id, status: "proposed" })} />
        <StatCard label="Tasdiqlangan" value={String(counts.confirmed)} icon="checkCircle" tone="success" href={href("/kpi/review/flags", { periodId: period.id, status: "confirmed" })} />
        <StatCard label="Bekor qilingan" value={String(counts.revoked)} icon="xCircle" tone="neutral" href={href("/kpi/review/flags", { periodId: period.id, status: "revoked" })} />
        <StatCard
          label={data.overNorm.enabled ? `Me'yordan ortiq (> ${data.overNorm.normMax})` : "Me'yordan ortiq"}
          value={data.overNorm.enabled ? String(data.overNorm.candidates.length) : "—"}
          unit={data.overNorm.enabled ? "tyutor" : "modelda yo'q"}
          icon="users"
          tone="info"
        />
      </div>

      <form method="get" role="search" aria-label="Flaglarni filtrlash" className="flex flex-wrap items-end gap-3 rounded-card border border-line bg-surface p-4">
        <input type="hidden" name="periodId" value={period.id} />
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs text-muted">
          Qidiruv (tyutor, talaba)
          <input name="q" defaultValue={q ?? ""} className={sel} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Flag turi
          <select name="kind" defaultValue={kindF ?? ""} className={sel}>
            <option value="">Hammasi</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {FLAG_LABELS[k].label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Holat
          <select name="status" defaultValue={status ?? ""} className={sel}>
            <option value="">Hammasi</option>
            <option value="proposed">Taklif</option>
            <option value="confirmed">Tasdiqlangan</option>
            <option value="revoked">Bekor qilingan</option>
          </select>
        </label>
        <button type="submit" className={cn(controlClasses, "h-9 px-3 text-sm font-medium text-fg hover:bg-hover")}>
          Qo&apos;llash
        </button>
        {status || kindF || q ? (
          <Link href={href("/kpi/review/flags", { periodId: period.id })} className="text-sm text-link hover:underline">
            Tozalash
          </Link>
        ) : null}
      </form>

      {flags.length ? (
        <Card padding="none">
          <Table columns={cols} rows={flags} getRowId={(f) => f.id} caption="Modifikator flaglari" activeRowId={flagId} rowTone={(f) => (f.status === "proposed" ? "warning" : undefined)} />
        </Card>
      ) : counts.proposed + counts.confirmed + counts.revoked === 0 ? (
        <EmptyState title="Bu davrda flag yo'q" description="Komissiya a'zosi taklif qilgach shu yerda paydo bo'ladi. Oddiy rad etish flag hisoblanmaydi." />
      ) : (
        <EmptyState variant="no-results" title="Filtrlarga mos flag yo'q" retryHref={href("/kpi/review/flags", { periodId: period.id })} />
      )}

      {data.overNorm.enabled && data.overNorm.candidates.length ? (
        <Card title={`Me'yordan ortiq talabali tyutorlar (> ${data.overNorm.normMax})`} subtitle="Komissiya qarorisiz ×1,10 qo'llanmaydi" padding="sm">
          <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm">
            {data.overNorm.candidates.map((t) => (
              <li key={t.id}>
                {t.name} <span className="te-num text-muted">({t.studentCount})</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {proposing ? (
        <UrlDrawer title={`Yangi flag · ${FLAG_LABELS[proposing].label}`} description={`${FLAG_LABELS[proposing].effect} · ${FLAG_LABELS[proposing].basis}`} closeHref={href("/kpi/review/flags", keep)}>
          <ProposeFlagForm
            kind={proposing}
            periodId={period.id}
            periodRange={{ from: period.startsOn, to: period.endsOn }}
            tutors={proposing === "over_norm" ? data.overNorm.candidates : data.tutors}
            tutorId={tutorParam}
            students={students}
            normMax={data.overNorm.normMax}
            action={proposeFlagAction}
            closeHref={href("/kpi/review/flags", keep)}
          />
        </UrlDrawer>
      ) : null}

      {flagId ? (
        <UrlDrawer title={selected ? `${selected.flagLabel}` : "Topilmadi"} description={selected ? `${selected.tutorName}${selected.facultyName ? ` · ${selected.facultyName}` : ""}` : undefined} closeHref={href("/kpi/review/flags", keep)}>
          {selected ? (
            <div className="flex flex-col gap-4">
              <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-muted">Holat</dt>
                <dd className="m-0">
                  <Badge size="sm" dot tone={STATUS_TONE[selected.status] ?? "neutral"}>
                    {selected.statusLabel}
                  </Badge>
                </dd>
                <dt className="text-muted">Ta&apos;siri</dt>
                <dd className="m-0">{selected.effect}</dd>
                {selected.flag === "student_winner" ? (
                  <>
                    <dt className="text-muted">Talaba</dt>
                    <dd className="m-0">
                      {selected.details.studentName}
                      {selected.details.groupName ? ` (${selected.details.groupName})` : ""}
                    </dd>
                    <dt className="text-muted">Tanlov</dt>
                    <dd className="m-0">
                      {selected.details.event} · {WINNER_LEVELS[selected.details.level ?? ""] ?? selected.details.level} · {selected.details.place}
                    </dd>
                    <dt className="text-muted">Sana</dt>
                    <dd className="m-0">{selected.details.wonOn ? formatDate(selected.details.wonOn) : "—"}</dd>
                  </>
                ) : null}
                {selected.flag === "over_norm" ? (
                  <>
                    <dt className="text-muted">Talabalar</dt>
                    <dd className="m-0 te-num">
                      {selected.details.studentCount} (me&apos;yor {selected.details.normMax})
                    </dd>
                  </>
                ) : null}
                <dt className="text-muted">Dalil</dt>
                <dd className="m-0 min-w-0 truncate">
                  {selected.evidenceUrl ? (
                    <a href={selected.evidenceUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-link hover:underline">
                      {selected.evidenceUrl}
                    </a>
                  ) : (
                    "—"
                  )}
                </dd>
                <dt className="text-muted">Taklif qildi</dt>
                <dd className="m-0">
                  {selected.proposedByName ?? "—"} · {formatDateTime(selected.createdAt)}
                </dd>
                {selected.confirmedByName ? (
                  <>
                    <dt className="text-muted">Tasdiqladi</dt>
                    <dd className="m-0">
                      {selected.confirmedByName} · {formatDateTime(selected.confirmedAt)} · {selected.decisionRef}
                    </dd>
                  </>
                ) : null}
                {selected.revokeReason ? (
                  <>
                    <dt className="text-muted">Bekor sababi</dt>
                    <dd className="m-0">{selected.revokeReason}</dd>
                  </>
                ) : null}
              </dl>
              {selected.note ? <p className="m-0 whitespace-pre-wrap rounded-md border border-line bg-sunken p-3 text-sm">{selected.note}</p> : null}
              {data.editable && selected.status !== "revoked" ? (
                <FlagDecisionForm
                  id={selected.id}
                  version={selected.version}
                  canConfirm={data.canConfirm && selected.status === "proposed" && !selected.mineProposed}
                  canRevoke={data.canConfirm || (selected.status === "proposed" && selected.mineProposed)}
                  action={decideFlagAction}
                  closeHref={href("/kpi/review/flags", keep)}
                />
              ) : null}
              {data.canConfirm && selected.status === "proposed" && selected.mineProposed ? <p className="m-0 text-xs text-muted">O&apos;zingiz taklif qilgan flagni boshqa a&apos;zo tasdiqlaydi (ikki kishi qoidasi).</p> : null}
            </div>
          ) : (
            <EmptyState variant="error" title="Sahifa topilmadi yoki sizda ko'rish huquqi yo'q." />
          )}
        </UrlDrawer>
      ) : null}
    </div>
  );
}
