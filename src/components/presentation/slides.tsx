import { extremeBy, NONE_KEY } from "@/server/presentation/calc";
import type { PresentationDto, Slice as DSlice } from "@/server/presentation/service";
import { ChartTitle, Facts, Hero, Hl, IssueList, PositiveList, SlideFooter, SlideFrame, Stat, StatusList, type Issue, type TableSpec } from "./kit";
import { C, facultyColor, facultyOrder, money, moneyParts, n1, n2, nInt, pct1, personName, SEQ_RISK, shortFaculty, signed, type Zone, zoneColor, zoneHigh, zoneLow } from "./theme";
import { Butterfly, Dot, Dumbbell, Gauge270, Heatmap, HBar, Histogram, LineChart, Lollipop, Stacked100 } from "./viz";

/*
 * D-132 · Taqdimot slaydlari (docs/design/presentation-spec.md §5): 1 slayd = 1 xabar, H1 — raqamli xulosa (DTO'dan formula bilan),
 * 5 arxetip (A hero raqam · B hero grafik · C taqqoslash · D ro'yxat · E stat qatori). Ma'lumotsiz bo'limlar (KPI hisoblanmagan,
 * tashrif < 10 yoki norma yo'q, davomat/akademik/kontrakt manbasi yo'q) yashiriladi va oxirgi slayddagi "Ma'lumot holati"ga tushadi.
 * Jadvallar (`tables`) — faqat "Hisobot" rejimi ilovasi va PDF oxiri.
 */

export type SlideDef = { id: string; title: string; content: React.ReactNode; tables: TableSpec[] };
export type SlideContext = { university: string; syncedAt: string | null };

const FEMALE = /ayol|qiz|female|аёл/i;
const MIN_BASE = 30;
const ORD: Record<number, string> = { 2: "ikkinchi", 3: "uchinchi", 4: "to'rtinchi", 5: "beshinchi", 6: "oltinchi", 7: "yettinchi", 8: "sakkizinchi", 9: "to'qqizinchi", 10: "o'ninchi" };
const NEUTRAL_PARTS = ["var(--p-accent)", "#5E7391", "#3B4A63", "#2C3A52"];

const qShort = (name: string | undefined | null) => /(\d+-chorak)/.exec(name ?? "")?.[1] ?? "Chorak";
const qYear = (name: string | undefined | null) => (name ?? "").replace(/\s*\(.*\)$/, "");
const dmy = (iso: string) => iso.slice(0, 10).split("-").reverse().join(".");
const solid = (xs: DSlice[]) => xs.filter((x) => x.key !== NONE_KEY && x.m.students >= MIN_BASE);
const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const genders = (d: PresentationDto) => {
  const fem = d.byGender.find((g) => FEMALE.test(g.name)) ?? null;
  const male = d.byGender.find((g) => g !== fem && g.key !== NONE_KEY) ?? null;
  return { fem, male };
};

function scopeText(d: PresentationDto): string {
  const parts = [d.selectedFacultyName ? shortFaculty(d.selectedFacultyName) : d.access.kind === "all" ? "Universitet bo'yicha" : "Ruxsat doirasidagi fakultetlar"];
  if (d.course) parts.push(d.courseOptions.find((c) => c.id === d.course)?.name ?? d.course);
  if (d.gender) parts.push(d.genderOptions.find((c) => c.id === d.gender)?.name ?? d.gender);
  return parts.join(" · ");
}

/* ───────── tayyor qatorlar (bir xil qoida — calc.extremeBy) ───────── */
const fac = (d: PresentationDto, order: string[]) => (x: DSlice) => ({ key: x.key, label: shortFaculty(x.name), title: x.name, dot: facultyColor(x.key, order) });

type Built = { id: string; title: string; eyebrow: string; sub?: string; headline: React.ReactNode; footer: string; body: React.ReactNode; tables?: TableSpec[] };

/* ═════════════ S1 · Titul ═════════════ */
function titleSlide(d: PresentationDto, ctx: SlideContext, foot: string): Built {
  const t = d.total;
  const attD = t.attendancePct !== null && t.attendancePrevPct !== null ? t.attendancePct - t.attendancePrevPct : null;
  const good: React.ReactNode =
    t.attendancePct !== null && t.attendancePct >= 85 ? (
      <>
        davomat <Hl tone="good">{pct1(t.attendancePct)}</Hl>
        {attD !== null ? ` (${signed(attD, " p.p.")})` : ""}
      </>
    ) : t.gpa !== null ? (
      <>
        o&apos;rtacha GPA <Hl tone="good">{n2(t.gpa)}</Hl>
      </>
    ) : null;
  const unpaid = t.contractPaidPct !== null ? 100 - t.contractPaidPct : null;
  const risk: React.ReactNode =
    t.coveragePct !== null && t.coveragePct < 80 ? (
      <>
        talabalarning <Hl tone="bad">{pct1(100 - t.coveragePct)}</Hl> tyutorsiz
      </>
    ) : t.academicDebtPct !== null && t.academicDebtPct >= 15 ? (
      <>
        <Hl tone="bad">{pct1(t.academicDebtPct)}</Hl> talaba akademik qarzdor
      </>
    ) : unpaid !== null && unpaid >= 50 ? (
      <>
        kontraktning <Hl tone="bad">{pct1(unpaid)}</Hl> to&apos;lanmagan
      </>
    ) : null;
  const q = qShort(d.quarter?.name);
  const headline = (
    <>
      {q}: {good}
      {good && risk ? ", lekin " : ""}
      {risk}
      {!good && !risk ? <><Hl>{nInt(t.students)}</Hl> faol talaba</> : null}
    </>
  );
  const dyn = d.dynamics.filter((x) => !x.future).map((x) => x.attendancePct);
  const debt = moneyParts(t.contractDebt);
  return {
    id: "title",
    title: "Titul",
    eyebrow: `Rahbariyat uchun · ${qYear(d.quarter?.name)}`,
    sub: `${ctx.university} — tyutorlik faoliyati`,
    headline,
    footer: foot,
    body: (
      <div className="flex flex-col gap-10">
        <div className="grid grid-cols-4 gap-8">
          <Stat boxed size={96} label="Faol talabalar" value={t.students} format="int" note={`${nInt(d.tutors.active)} faol tyutor`} />
          <Stat boxed size={96} label="Tyutor qamrovi" value={t.coveragePct} format="pct" zone={zoneHigh(t.coveragePct, 95, 80)} zoneText="me'yor 95%" />
          <Stat
            boxed
            size={96}
            label="O'rtacha davomat"
            value={t.attendancePct}
            format="pct"
            spark={dyn}
            zone={attD !== null ? (attD >= 0 ? "good" : "bad") : undefined}
            zoneText={attD !== null ? `${signed(attD, " p.p.")} oldingi chorakka` : undefined}
          />
          {t.contractDebt !== null ? (
            <Stat boxed size={96} label="Kontrakt qarzi" value={null} format="d1" display={debt.num} unit={debt.unit.replace(" so'm", "")} zone={zoneLow(unpaid, 20, 50)} zoneText={`${pct1(unpaid)} to'lanmagan`} />
          ) : (
            <Stat boxed size={96} label="Akademik qarzdorlar" value={t.academicDebtors} format="int" zone={zoneLow(t.academicDebtPct, 10, 20)} zoneText={pct1(t.academicDebtPct)} />
          )}
        </div>
        <dl className="pa-in grid grid-cols-4 gap-8 border-t pt-8" style={{ borderColor: C.border }}>
          {[
            { k: "Akademik qarzdorlar", v: nInt(t.academicDebtors), sub: pct1(t.academicDebtPct), zone: zoneLow(t.academicDebtPct, 10, 20) },
            { k: "O'rtacha GPA", v: n2(t.gpa), sub: "5 ballik shkala" },
            { k: "Qizil zona (yuqori xavf)", v: nInt(t.riskHigh), sub: "talaba" },
            { k: "Tyutorsiz talabasi bor guruhlar", v: nInt(d.tutors.unassignedGroups), sub: "guruh" },
          ]
            .filter((x) => x.v !== "—")
            .map((x) => (
              <div key={x.k} className="min-w-0 px-2">
                <dt className="truncate py-0.5 text-[22px] leading-[1.3] text-[var(--p-t2)]">{x.k}</dt>
                <dd className="mt-1 flex items-baseline gap-3 whitespace-nowrap">
                  <span className="text-[56px] font-bold leading-none tracking-[-0.02em] tabular-nums" style={{ color: x.zone ? zoneColor(x.zone) : C.t1 }}>
                    {x.v}
                  </span>
                  <span className="text-[22px] text-[var(--p-t3)]">{x.sub}</span>
                </dd>
              </div>
            ))}
        </dl>
      </div>
    ),
  };
}

/* ═════════════ S2 · Kontingent (A) ═════════════ */
function contingentSlide(d: PresentationDto, order: string[], foot: string): Built {
  const t = d.total;
  const { fem, male } = genders(d);
  const forms = [...d.byForm].filter((f) => f.m.students > 0).sort((a, b) => b.m.students - a.m.students);
  const formParts = [...forms.slice(0, 3).map((f, i) => ({ key: f.key, label: f.name, value: f.m.students, color: NEUTRAL_PARTS[i]! })), ...(forms.length > 3 ? [{ key: "__o", label: "Boshqa", value: forms.slice(3).reduce((a, f) => a + f.m.students, 0), color: NEUTRAL_PARTS[3]! }] : [])];
  const pays = [...d.byPayment].filter((p) => p.m.students > 0).sort((a, b) => b.m.students - a.m.students);
  const share = (n: number | undefined) => (t.students && n !== undefined ? (n / t.students) * 100 : null);
  const fs = d.byFaculty.filter((f) => f.key !== NONE_KEY && f.m.students > 0).sort((a, b) => b.m.students - a.m.students);
  const top = forms[0];
  const f = fac(d, order);
  return {
    id: "contingent",
    title: "Kontingent",
    eyebrow: "Kontingent",
    headline: (
      <>
        <Hl>{nInt(t.students)}</Hl> faol talaba{fem ? <> — {pct1(share(fem.m.students))} qizlar</> : null}
        {top ? <>, {pct1(share(top.m.students))} {top.name.toLowerCase()}</> : null}
      </>
    ),
    footer: `Manba: HEMIS (faol talabalar) · ${foot}`,
    body: (
      <div className="grid h-full grid-cols-12 gap-8">
        <div className="col-span-5 flex flex-col justify-between">
          <Hero value={t.students} format="int" caption={`faol talaba · ${fs.length} fakultet`} />
          <div className="flex flex-col gap-7">
            {fem && male ? (
              <Stacked100
                title="Jins"
                label="Talabalar jins bo'yicha"
                parts={[
                  { key: fem.key, label: fem.name, value: fem.m.students, color: C.female },
                  { key: male.key, label: male.name, value: male.m.students, color: C.male },
                ]}
              />
            ) : null}
            <Stacked100 title="Ta'lim shakli" label="Talabalar ta'lim shakli bo'yicha" parts={formParts} />
            <Stacked100 title="To'lov shakli" label="Talabalar to'lov shakli bo'yicha" parts={pays.map((p, i) => ({ key: p.key, label: p.name, value: p.m.students, color: NEUTRAL_PARTS[i] ?? NEUTRAL_PARTS[3]! }))} />
          </div>
        </div>
        <div className="col-span-7 flex flex-col pl-8">
          <ChartTitle unit="talabalar soni">Fakultetlar</ChartTitle>
          <div className="flex flex-1 flex-col justify-center">
            <HBar label="Fakultetlar bo'yicha talabalar" items={fs.map((x) => ({ ...f(x), value: x.m.students, display: nInt(x.m.students), color: x.key === d.selectedFacultyId ? C.accent : C.neutral }))} barH={40} gap={34} />
          </div>
        </div>
      </div>
    ),
  };
}

/* ═════════════ S3 · Tyutor qamrovi (A) ═════════════ */
function coverageSlide(d: PresentationDto, order: string[], foot: string): Built {
  const t = d.total;
  const fs = d.byFaculty.filter((x) => x.key !== NONE_KEY && x.m.students > 0 && x.m.coveragePct !== null).sort((a, b) => b.m.coveragePct! - a.m.coveragePct!);
  const below = fs.filter((x) => x.m.coveragePct! < 60);
  const lows = extremeBy(fs, (x) => x.m.coveragePct, "min");
  const share = t.coveragePct === null ? null : 100 - t.coveragePct;
  const tutorsBy = new Map(d.tutors.byFaculty.map((r) => [r.id ?? NONE_KEY, r.tutors]));
  const f = fac(d, order);
  const clause =
    below.length && below.length === fs.length && fs.length > 1
      ? `${fs.length} fakultetning hammasida qamrov 60% dan past`
      : below.length
        ? `${below.length} ta fakultetda qamrov 60% dan past`
        : lows.length
          ? `eng past qamrov — ${lows.map((x) => shortFaculty(x.name)).join(", ")} (${pct1(lows[0]!.m.coveragePct)})`
          : "";
  return {
    id: "coverage",
    title: "Tyutor qamrovi",
    eyebrow: "Tyutorlar · qamrov",
    headline:
      t.unassigned > 0 ? (
        <>
          <Hl tone={zoneLow(share, 5, 20)}>{nInt(t.unassigned)}</Hl> talaba ({pct1(share)}) tyutorsiz{clause ? ` — ${clause}` : ""}
        </>
      ) : (
        <>
          Tyutor qamrovi <Hl tone="good">{pct1(t.coveragePct)}</Hl> — barcha faol talabalar tyutorga biriktirilgan
        </>
      ),
    footer: `Manba: ERP tyutor biriktirishlari · ${foot}${d.notes.tutorFilters ? ` · ${d.notes.tutorFilters}` : ""}`,
    body: (
      <div className="grid h-full grid-cols-12 gap-8">
        <div className="col-span-4 flex flex-col justify-between">
          <Hero value={share} format="pct" tone={zoneLow(share, 5, 20)} caption="talaba tyutorsiz" />
          <Facts
            items={[
              { k: "Tyutorsiz talabalar", v: nInt(t.unassigned) },
              { k: "Tyutorsiz talabasi bor guruhlar", v: nInt(d.tutors.unassignedGroups) },
              { k: "Faol tyutorlar", v: nInt(d.tutors.active) },
            ]}
          />
        </div>
        <div className="col-span-8 flex flex-col pl-8">
          <ChartTitle unit="% · tyutorlar soni">Fakultetlar: tyutor qamrovi</ChartTitle>
          <div className="flex flex-1 flex-col justify-center">
            <HBar
              label="Tyutor qamrovi fakultetlar bo'yicha"
              items={fs.map((x) => ({ ...f(x), value: x.m.coveragePct, display: pct1(x.m.coveragePct), color: zoneColor(zoneHigh(x.m.coveragePct, 95, 80)), extra: `${nInt(tutorsBy.get(x.key) ?? 0)} tyutor` }))}
              max={100}
              track
              norm={{ value: 95, label: "me'yor 95%" }}
              extraW={130}
              barH={28}
              gap={26}
            />
          </div>
        </div>
      </div>
    ),
    tables: [{ caption: "Tyutorlar fakultetlar bo'yicha", columns: ["Fakultet", "Tyutorlar", "Talabalar", "Tyutorsiz"], rows: d.tutors.byFaculty.map((r) => [r.name, nInt(r.tutors), nInt(r.students), nInt(r.unassigned)]) }],
  };
}

/* ═════════════ S4 · Tyutor yuklamasi (B) ═════════════ */
function loadSlide(d: PresentationDto, foot: string): Built {
  const T = d.tutors;
  const over = T.buckets.find((b) => b.key === "gt180")?.n ?? 0;
  const inNorm = T.buckets.find((b) => b.key === "120-150")?.n ?? 0;
  const kind = (k: string) => (k === "120-150" ? "norm" : k === "gt180" ? "bad" : k === "151-180" ? "warn" : "neutral") as "norm" | "bad" | "warn" | "neutral";
  return {
    id: "load",
    title: "Tyutor yuklamasi",
    eyebrow: "Tyutorlar · yuklama",
    headline: (
      <>
        O&apos;rtacha yuklama <Hl>{nInt(T.avgLoad)}</Hl> talaba —{" "}
        {over > 0 ? (
          <>
            <Hl tone="bad">{nInt(over)}</Hl> tyutor me&apos;yordan (180) oshgan
          </>
        ) : (
          <>
            {nInt(inNorm)} tyutor me&apos;yorda (120–150)
          </>
        )}
      </>
    ),
    footer: `Manba: ERP tyutor biriktirishlari · ${foot}${d.notes.tutorFilters ? ` · ${d.notes.tutorFilters}` : ""}`,
    body: (
      <div className="grid h-full grid-cols-12 gap-8">
        <div className="col-span-7 flex flex-col">
          <ChartTitle unit="tyutorlar soni">Yuklama taqsimoti</ChartTitle>
          <Histogram label="Tyutorlar yuklama oraliqlari bo'yicha" height={430} caption="biriktirilgan faol talabalar soni / tyutor" bins={T.buckets.map((b) => ({ key: b.key, label: b.label.replace(" (me'yor)", ""), n: b.n, kind: kind(b.key) }))} />
        </div>
        <div className="col-span-5 flex flex-col pl-8">
          <ChartTitle unit="tyutorsiz / jami">Eng ko&apos;p tyutorsiz guruhlar</ChartTitle>
          <ol className="flex flex-col">
            {T.unassignedGroupsTop.slice(0, 5).map((g, i) => (
              <li key={g.id} className="pa-in grid grid-cols-[minmax(0,1fr)_auto] items-center gap-6 border-b py-4" style={{ borderColor: C.border, animationDelay: `${i * 40}ms` }}>
                <div className="min-w-0">
                  <p className="line-clamp-2 text-[24px] font-medium leading-tight text-[var(--p-t1)]" title={g.name}>
                    {g.name}
                  </p>
                  <p className="mt-1 truncate py-0.5 text-[20px] leading-[1.3] text-[var(--p-t3)]" title={g.faculty ?? undefined}>
                    {shortFaculty(g.faculty)}
                    {g.course ? ` · ${g.course}` : ""}
                  </p>
                </div>
                <span className="whitespace-nowrap text-[32px] font-bold tabular-nums text-[var(--p-t1)]">
                  {nInt(g.unassigned)}
                  <span className="text-[24px] font-medium text-[var(--p-t3)]"> / {nInt(g.students)}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    ),
    tables: [
      { caption: "Yuklama taqsimoti", columns: ["Oraliq (talaba / tyutor)", "Tyutorlar"], rows: T.buckets.map((b) => [b.label, nInt(b.n)]) },
      { caption: "Tyutorsiz guruhlar (eng ko'p)", columns: ["Guruh", "Fakultet", "Kurs", "Tyutorsiz / jami"], rows: T.unassignedGroupsTop.map((g) => [g.name, g.faculty, g.course, `${nInt(g.unassigned)} / ${nInt(g.students)}`]) },
    ],
  };
}

/* ═════════════ S5 · Davomat (B, dumbbell) ═════════════ */
function attendanceSlide(d: PresentationDto, order: string[], foot: string): Built {
  const t = d.total;
  const fs = solid(d.byFaculty).filter((x) => x.m.attendancePct !== null).sort((a, b) => b.m.attendancePct! - a.m.attendancePct!);
  const his = extremeBy(fs, (x) => x.m.attendancePct, "max");
  const los = extremeBy(fs, (x) => x.m.attendancePct, "min");
  const spread = his[0] && los[0] ? his[0].m.attendancePct! - los[0].m.attendancePct! : null;
  const attD = t.attendancePrevPct !== null ? t.attendancePct! - t.attendancePrevPct : null;
  const vals = fs.flatMap((x) => [x.m.attendancePct, x.m.attendancePrevPct]).filter((v): v is number => v !== null);
  const min = Math.min(85, Math.floor((Math.min(...vals, 100) - 1) / 5) * 5);
  const step = (100 - min) / 3 >= 5 ? Math.ceil((100 - min) / 3 / 5) * 5 : 5;
  const ticks: number[] = [];
  for (let v = 100; v >= min; v -= step) ticks.unshift(v);
  const f = fac(d, order);
  const { fem, male } = genders(d);
  const courses = d.byCourse.filter((c) => c.key !== NONE_KEY && c.m.attendancePct !== null);
  const prevL = d.prevQuarter ? qShort(d.prevQuarter.name) : "oldingi chorak";
  const Mini = ({ x, label }: { x: DSlice; label: string }) => {
    const dd = x.m.attendancePrevPct !== null ? x.m.attendancePct! - x.m.attendancePrevPct : null;
    return (
      <li className="flex items-baseline justify-between gap-4 py-1">
        <span className="text-[22px] text-[var(--p-t2)]">{label}</span>
        <span className="whitespace-nowrap tabular-nums">
          <span className="text-[24px] font-semibold text-[var(--p-t1)]">{pct1(x.m.attendancePct)}</span>
          {dd !== null ? <span className="ml-3 text-[20px] font-semibold" style={{ color: dd >= 0 ? C.good : C.bad }}>{signed(dd)}</span> : null}
        </span>
      </li>
    );
  };
  return {
    id: "attendance",
    title: "Davomat",
    eyebrow: "Davomat",
    headline: (
      <>
        Davomat <Hl tone={zoneHigh(t.attendancePct, 85, 75)}>{pct1(t.attendancePct)}</Hl>
        {attD !== null ? ` (${signed(attD, " p.p.")})` : ""}
        {spread !== null && fs.length > 1 ? ` — fakultetlar orasidagi farq ${n1(spread)} p.p.` : ""}
      </>
    ),
    footer: `Manba: HEMIS davomat (guruh, darslar bo'yicha og'irlikli) · ${foot}`,
    body: (
      <div className="grid h-full grid-cols-12 gap-8">
        <div className="col-span-9 flex flex-col">
          <ChartTitle unit={`% · ${prevL} → ${qShort(d.quarter?.name)}`}>Fakultetlar</ChartTitle>
          <Dumbbell
            label="Davomat fakultetlar bo'yicha, oldingi va joriy chorak"
            items={fs.map((x) => ({ ...f(x), cur: x.m.attendancePct, prev: x.m.attendancePrevPct, color: zoneColor(zoneHigh(x.m.attendancePct, 85, 75)) }))}
            min={min}
            max={100}
            ticks={ticks}
            fmt={(v) => n1(v)}
            deltaFmt={(v) => signed(v)}
            prevLabel={prevL}
            curLabel={qShort(d.quarter?.name)}
          />
        </div>
        <div className="col-span-3 flex flex-col gap-8 border-l pl-8" style={{ borderColor: C.border }}>
          <div className="pa-in">
            <p className="mb-2 text-[20px] font-semibold uppercase tracking-[0.12em] text-[var(--p-t3)]">Kurslar</p>
            <ul>
              {courses.map((c) => (
                <Mini key={c.key} x={c} label={c.name} />
              ))}
            </ul>
          </div>
          {fem && male && fem.m.attendancePct !== null && male.m.attendancePct !== null ? (
            <div className="pa-in">
              <p className="mb-2 text-[20px] font-semibold uppercase tracking-[0.12em] text-[var(--p-t3)]">Jins</p>
              <ul>
                <Mini x={fem} label={fem.name} />
                <Mini x={male} label={male.name} />
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    ),
    tables: [
      { caption: "Davomat kurslar bo'yicha", columns: ["Kurs", "Davomat", "Oldingi chorak"], rows: courses.map((c) => [c.name, pct1(c.m.attendancePct), pct1(c.m.attendancePrevPct)]) },
      { caption: "Eng past davomatli guruhlar", columns: ["Guruh", "Fakultet", "Talabalar", "Davomat"], rows: d.attendance.bottomGroups.map((g) => [g.name, g.faculty, nInt(g.students), pct1(g.pct)]) },
      { caption: "Eng yuqori davomatli guruhlar", columns: ["Guruh", "Fakultet", "Talabalar", "Davomat"], rows: d.attendance.topGroups.map((g) => [g.name, g.faculty, nInt(g.students), pct1(g.pct)]) },
    ],
  };
}

/* ═════════════ S6 · Akademik (E + heatmap) ═════════════ */
function academicSlide(d: PresentationDto, order: string[], foot: string): Built {
  const t = d.total;
  const fs = d.byFaculty.filter((x) => x.key !== NONE_KEY && x.m.academicKnown >= MIN_BASE);
  const ws = extremeBy(fs, (x) => x.m.academicDebtPct, "max");
  const w = ws[0];
  const names = ws.map((x) => shortFaculty(x.name)).join(" va ");
  const every = w && w.m.academicDebtPct! >= 20 ? ORD[Math.round(100 / w.m.academicDebtPct!)] : undefined;
  // Baho ma'lumoti deyarli yo'q kurs (masalan, birinchi sessiyasi bo'lmagan 1-kurs) ustuni chiqarilmaydi — "Ma'lumot holati"da qayd etiladi.
  const cols = d.byCourse.filter((c) => c.key !== NONE_KEY && c.m.academicKnown >= MIN_BASE).map((c) => ({ key: c.key, label: c.name }));
  const rows = d.byFaculty.filter((x) => x.key !== NONE_KEY && x.m.students > 0).sort((a, b) => (b.m.academicDebtPct ?? -1) - (a.m.academicDebtPct ?? -1));
  const f = fac(d, order);
  const cellOf = (fk: string, ck: string) => d.byFacultyCourse.find((x) => x.faculty === fk && x.course === ck)?.m ?? null;
  return {
    id: "academic",
    title: "Akademik",
    eyebrow: "Akademik natijalar",
    headline: (
      <>
        <Hl tone="bad">{nInt(t.academicDebtors)}</Hl> akademik qarzdor ({pct1(t.academicDebtPct)})
        {w ? (every ? ` — ${names}da har ${every} talaba` : ` — eng yuqori ulush: ${names} (${pct1(w.m.academicDebtPct)})`) : ""}
      </>
    ),
    footer: `Manba: HEMIS baholar, ${d.sources.closedYear ?? "—"} o'quv yili yakuni · ${foot}`,
    body: (
      <div className="grid h-full grid-cols-12 gap-8">
        <div className="col-span-3 flex flex-col justify-between">
          <Stat label="Akademik qarzdorlar" value={t.academicDebtors} format="int" tone="bad" note={`${pct1(t.academicDebtPct)} · ${nInt(t.academicKnown)} talaba ma'lumoti`} />
          <Stat label="O'rtacha GPA" value={t.gpa} format="d2" note="5 ballik shkala" />
          <Stat label="GPA 3,0 dan past" value={t.gpaLow} format="int" unit="talaba" />
        </div>
        <div className="col-span-9 flex flex-col pl-8">
          <ChartTitle unit="% · fakultet × kurs">Akademik qarzdorlar ulushi</ChartTitle>
          <Heatmap
            label="Akademik qarzdorlar ulushi fakultet va kurs kesimida"
            rows={rows.map((x) => f(x))}
            cols={cols}
            scale={SEQ_RISK}
            domain={[0, 30]}
            legend={["0%", "30%+"]}
            labelW={290}
            cellH={62}
            cell={(fk, ck) => {
              const m = cellOf(fk, ck);
              if (!m || !m.students) return { v: null, text: "", tip: "talaba yo'q" };
              if (m.academicKnown < MIN_BASE) return { v: null, text: "", hatch: true, tip: `kam ma'lumot (${m.academicKnown} talaba)` };
              return { v: m.academicDebtPct, text: n1(m.academicDebtPct), tip: `${m.academicDebtors} / ${m.academicKnown} talaba · ${pct1(m.academicDebtPct)} · GPA ${n2(m.gpa)}` };
            }}
          />
        </div>
      </div>
    ),
    tables: [sliceTable("Akademik ko'rsatkichlar — fakultetlar", d.byFaculty), sliceTable("Akademik ko'rsatkichlar — kurslar", d.byCourse)],
  };
}

/* ═════════════ S7 · Kontrakt (A + B) ═════════════ */
function contractSlide(d: PresentationDto, order: string[], foot: string): Built {
  const t = d.total;
  const unpaid = t.contractPaidPct !== null ? 100 - t.contractPaidPct : null;
  const debt = moneyParts(t.contractDebt);
  const fs = d.byFaculty.filter((x) => x.key !== NONE_KEY && x.m.contractStudents > 0).sort((a, b) => (b.m.contractDebt ?? 0) - (a.m.contractDebt ?? 0));
  const unitBn = (t.contractDebt ?? 0) >= 1e9;
  const f = fac(d, order);
  return {
    id: "contract",
    title: "Kontrakt",
    eyebrow: "Kontrakt to'lovlari",
    headline: (
      <>
        Kontrakt qarzi <Hl tone="warn">{debt.num}</Hl> {debt.unit}
        {unpaid !== null ? (
          <>
            {" "}— <Hl tone={zoneLow(unpaid, 20, 50)}>{pct1(unpaid)}</Hl> hali to&apos;lanmagan
          </>
        ) : null}
      </>
    ),
    footer: `Manba: HEMIS kontraktlar, ${d.sources.contractYear ?? "—"} o'quv yili · ${foot}`,
    body: (
      <div className="grid h-full grid-cols-12 gap-8">
        <div className="col-span-5 flex flex-col items-center justify-between">
          <Gauge270 label="Kontrakt summasining to'lanmagan ulushi" value={unpaid} color={zoneColor(zoneLow(unpaid, 20, 50))} center={pct1(unpaid)} sub="to'lanmagan" size={380} />
          <div className="w-full">
            <Facts
              items={[
                { k: "Qarzdor talabalar", v: `${nInt(t.contractDebtors)} / ${nInt(t.contractStudents)}` },
                { k: "O'rtacha qarz", v: t.contractDebtors ? money((t.contractDebt ?? 0) / t.contractDebtors) : "—" },
              ]}
            />
          </div>
        </div>
        <div className="col-span-7 flex flex-col pl-8">
          <ChartTitle unit={unitBn ? "qarz, mlrd so'm" : "qarz, mln so'm"}>Fakultetlar</ChartTitle>
          <div className="flex flex-1 flex-col justify-center">
            <HBar
              label="Kontrakt qarzi fakultetlar bo'yicha"
              items={fs.map((x) => ({
                ...f(x),
                value: x.m.contractDebt,
                display: n1((x.m.contractDebt ?? 0) / (unitBn ? 1e9 : 1e6)),
                color: C.neutral,
                extra: (
                  <>
                    {nInt(x.m.contractDebtors)} qarzdor
                    <br />
                    to&apos;lov {pct1(x.m.contractPaidPct)}
                  </>
                ),
              }))}
              labelW={270}
              extraW={190}
              barH={28}
              gap={24}
            />
          </div>
        </div>
      </div>
    ),
    tables: [
      { caption: "Kontrakt — kurslar", columns: ["Kurs", "Qarzdorlar", "Qarz", "To'lov"], rows: d.byCourse.filter((c) => c.m.contractStudents > 0).map((c) => [c.name, nInt(c.m.contractDebtors), money(c.m.contractDebt), pct1(c.m.contractPaidPct)]) },
      { caption: "Kontrakt — fakultetlar", columns: ["Fakultet", "Qarzdorlar", "Qarz", "To'lov"], rows: fs.map((x) => [x.name, nInt(x.m.contractDebtors), money(x.m.contractDebt), pct1(x.m.contractPaidPct)]) },
    ],
  };
}

/* ═════════════ S8 · Tashriflar (shartli, E) ═════════════ */
function visitsSlide(d: PresentationDto, order: string[], foot: string): Built {
  const v = d.visits;
  const rows = v.byFaculty.filter((r) => r.normPct !== null).sort((a, b) => b.normPct! - a.normPct!);
  const top = Math.max(100, ...rows.map((r) => r.normPct!));
  return {
    id: "visits",
    title: "Tashriflar",
    eyebrow: "Turar joyga tashriflar",
    headline: (
      <>
        Tashrif normasi <Hl tone={zoneHigh(v.normPct, 90, 60)}>{pct1(v.normPct)}</Hl> bajarildi — <Hl tone={v.lowNormCount ? "bad" : "good"}>{nInt(v.lowNormCount)}</Hl> tyutor 50% dan past
      </>
    ),
    footer: `Manba: ERP tashriflar · ${foot}`,
    body: (
      <div className="flex h-full flex-col gap-10">
        <div className="grid grid-cols-3 gap-8">
          <Stat label="Tashriflar" value={v.count} format="int" zone={v.prevCount !== null ? (v.count >= v.prevCount ? "good" : "bad") : undefined} zoneText={v.prevCount !== null ? `${signed(v.count - v.prevCount)} oldingi chorakka` : undefined} />
          <Stat label="Qabul qilingan" value={v.count ? (v.approved / v.count) * 100 : null} format="pct" note={`${nInt(v.approved)} tashrif`} />
          <Stat label="Ko'rib chiqilmagan" value={v.pending} format="int" note={`rad etilgan: ${nInt(v.rejected)}`} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <ChartTitle unit="norma bajarilishi, %">Fakultetlar</ChartTitle>
          <HBar
            label="Tashrif normasi fakultetlar bo'yicha"
            items={rows.map((r) => ({ key: r.id ?? NONE_KEY, label: shortFaculty(r.name), title: r.name, dot: facultyColor(r.id, order), value: r.normPct, display: pct1(r.normPct), color: zoneColor(zoneHigh(r.normPct, 90, 60)), extra: `${nInt(r.count)} tashrif` }))}
            max={top}
            track
            norm={{ value: 100, label: "norma 100%" }}
            extraW={160}
            gap={16}
          />
        </div>
      </div>
    ),
    tables: [
      { caption: "Tashriflar fakultetlar bo'yicha", columns: ["Fakultet", "Tashriflar", "Qabul", "Norma"], rows: v.byFaculty.map((r) => [r.name, nInt(r.count), nInt(r.approved), pct1(r.normPct)]) },
      { caption: "Normasi past tyutorlar", columns: ["Tyutor", "Fakultet", "Bajarilish"], rows: v.lowNorm.map((x) => [personName(x.name, true), x.faculty, pct1(x.value)]) },
    ],
  };
}

/* ═════════════ S9 · KPI (shartli) ═════════════ */
function kpiSlide(d: PresentationDto, order: string[], foot: string): Built {
  const k = d.kpi;
  const rows = k.byFaculty.filter((r) => r.kpiAvg !== null);
  const below = rows.filter((r) => r.kpiAvg! < 70).length;
  const dyn = d.dynamics.filter((x) => !x.future);
  const kd = k.avg !== null && k.prevAvg !== null ? k.avg - k.prevAvg : null;
  const catCols = [C.good, C.accent, C.info, C.warn, C.bad, C.neutral];
  return {
    id: "kpi",
    title: "KPI",
    eyebrow: "KPI",
    headline: (
      <>
        KPI o&apos;rtacha <Hl>{n1(k.avg)}</Hl> ball{kd !== null ? ` (${signed(kd)})` : ""}
        {rows.length ? ` — ${rows.length} fakultetdan ${below} tasi 70 dan past` : ""}
      </>
    ),
    footer: `Manba: ERP KPI natijalari · ${foot}`,
    body: (
      <div className="grid h-full grid-cols-12 gap-8">
        <div className="col-span-7 flex flex-col">
          <ChartTitle unit="o'rtacha ball, 0–100">Fakultetlar</ChartTitle>
          <Lollipop
            label="KPI o'rtacha ball fakultetlar bo'yicha"
            max={100}
            norm={{ value: 70, label: "70" }}
            items={rows.map((r, i) => ({ key: r.id ?? String(i), label: shortFaculty(r.name), title: r.name, dot: facultyColor(r.id, order), value: r.kpiAvg, display: n1(r.kpiAvg), rank: i + 1, focus: i < 3 }))}
          />
        </div>
        <div className="col-span-5 flex flex-col gap-10 pl-8">
          <Stacked100 title="Toifalar" label="KPI toifalari" parts={k.categories.map((c, i) => ({ key: c.name, label: c.name, value: c.n, color: catCols[i] ?? C.neutral }))} />
          {dyn.filter((x) => x.kpiAvg !== null).length >= 3 ? (
            <LineChart label="KPI chorak dinamikasi" labels={dyn.map((x) => qShort(x.label))} series={[{ key: "kpi", label: "KPI", color: C.accent, values: dyn.map((x) => x.kpiAvg) }]} w={720} h={340} />
          ) : (
            <Stat label="Baholangan tyutorlar" value={k.evaluated} format="int" display={`${nInt(k.evaluated)} / ${nInt(k.tutors)}`} />
          )}
        </div>
      </div>
    ),
    tables: [{ caption: "Fakultetlar KPI", columns: ["Fakultet", "KPI o'rtacha", "Baholangan"], rows: k.byFaculty.map((r) => [r.name, n1(r.kpiAvg), nInt(r.kpiN)]) }],
  };
}

/* ═════════════ S10 · Peshqadamlar (D) ═════════════ */
function leadersSlide(d: PresentationDto, order: string[], foot: string): Built {
  const L = d.leaders;
  const ranking = d.ranking.filter((r) => r.score !== null);
  const t1 = L.tutors[0];
  const f1 = ranking[0];
  const basis = L.basis === "kpi" ? "KPI ball" : "Kompozit indeks (KPI hisoblanmagan): tashrif, davomat, GPA, qarz darajalari, 0–100";
  return {
    id: "leaders",
    title: "Peshqadamlar",
    eyebrow: "Peshqadamlar",
    headline: (
      <>
        Yetakchi: {f1 ? <>{shortFaculty(f1.name)} (<Hl>{n1(f1.score)}</Hl>)</> : null}
        {f1 && t1 ? " va " : ""}
        {t1 ? <>tyutor {personName(t1.name)} (<Hl>{n1(t1.value)}</Hl>)</> : null}
      </>
    ),
    footer: `${basis} · ${foot}`,
    body: (
      <div className="grid h-full grid-cols-12 gap-8">
        <div className="col-span-6 flex flex-col">
          <ChartTitle unit="reyting balli, 0–100">Fakultetlar reytingi</ChartTitle>
          <Lollipop
            label="Fakultetlar reytingi"
            max={100}
            labelW={270}
            rowH={68}
            items={ranking.map((r, i) => ({ key: r.id ?? String(i), label: shortFaculty(r.name), title: r.name, dot: facultyColor(r.id, order), value: r.score, display: n1(r.score), rank: r.rank ?? i + 1, focus: (r.rank ?? i + 1) <= 3 }))}
          />
        </div>
        <div className="col-span-6 flex flex-col pl-8">
          <ChartTitle unit={L.basis === "kpi" ? "KPI ball" : "indeks"}>Top-5 tyutor</ChartTitle>
          <ol className="flex flex-col gap-3">
            {L.tutors.slice(0, 5).map((x, i) => (
              <li
                key={x.id}
                className="pa-in grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-5 rounded-[20px] border px-6 py-4"
                style={{
                  borderColor: i === 0 ? "rgba(45,212,191,.35)" : C.border,
                  background: i === 0 ? C.accentSoft : "transparent",
                  boxShadow: i === 0 ? "0 0 0 1px rgba(45,212,191,.35), 0 0 32px rgba(45,212,191,.18)" : undefined,
                  animationDelay: `${i * 40}ms`,
                }}
              >
                <span className="text-[32px] font-bold tabular-nums" style={{ color: i === 0 ? C.accent : C.t3 }}>
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="truncate py-0.5 text-[28px] font-semibold leading-[1.3] text-[var(--p-t1)]" title={personName(x.name, true)}>
                    {personName(x.name)}
                  </p>
                  <p className="mt-1 flex items-center gap-2 text-[20px] text-[var(--p-t3)]">
                    <Dot color={facultyColor(d.faculties.find((ff) => ff.name === x.faculty?.replace(/\s+/g, " ").trim())?.id, order)} />
                    <span className="truncate" title={x.faculty ?? undefined}>
                      {shortFaculty(x.faculty)}
                    </span>
                    <span>· {nInt(x.students)} talaba</span>
                  </p>
                </div>
                <span className="text-[36px] font-bold tabular-nums text-[var(--p-t1)]">{n1(x.value)}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    ),
    tables: [
      { caption: "Top-10 tyutor", columns: ["O'rin", "Tyutor", "Fakultet", "Talabalar", L.basis === "kpi" ? "KPI" : "Indeks"], rows: L.tutors.map((x, i) => [i + 1, personName(x.name, true), x.faculty, nInt(x.students), n1(x.value)]) },
      { caption: "Fakultetlar reytingi", columns: ["O'rin", "Fakultet", "Reyting balli", "Davomat", "Akad. qarz", "KPI", "Tashrif normasi"], rows: d.ranking.map((r) => [r.rank ?? "—", r.name, n1(r.score), pct1(r.attendancePct), pct1(r.academicDebtPct), n1(r.kpiAvg), pct1(r.visitPct)]) },
    ],
  };
}

/* ═════════════ Solishtirish (C) ═════════════ */
function compareSlide(d: PresentationDto, order: string[], foot: string): Built {
  const [a, b] = d.compare!;
  const ca = facultyColor(a.id, order);
  const cb = facultyColor(b.id, order);
  const rows: { label: string; a: number | null; b: number | null; f: (v: number | null) => string; up: boolean }[] = [
    { label: "Talabalar", a: a.m.students, b: b.m.students, f: nInt, up: true },
    { label: "Tyutor qamrovi", a: a.m.coveragePct, b: b.m.coveragePct, f: pct1, up: true },
    { label: "Davomat", a: a.m.attendancePct, b: b.m.attendancePct, f: pct1, up: true },
    { label: "Akademik qarz", a: a.m.academicDebtPct, b: b.m.academicDebtPct, f: pct1, up: false },
    { label: "O'rtacha GPA", a: a.m.gpa, b: b.m.gpa, f: n2, up: true },
    { label: "Kontrakt to'lovi", a: a.m.contractPaidPct, b: b.m.contractPaidPct, f: pct1, up: true },
    { label: "Reyting balli", a: a.rank?.score ?? null, b: b.rank?.score ?? null, f: n1, up: true },
  ];
  const courses = [...new Set([...a.courses, ...b.courses].map((c) => c.key))].filter((k) => k !== NONE_KEY).sort((x, y) => x.localeCompare(y, "uz", { numeric: true }));
  const cname = (k: string) => a.courses.find((c) => c.key === k)?.name ?? b.courses.find((c) => c.key === k)?.name ?? k;
  return {
    id: "compare",
    title: "Solishtirish",
    eyebrow: "Solishtirish",
    headline: (
      <>
        {shortFaculty(a.name)} va {shortFaculty(b.name)}: reyting balli <Hl>{n1(a.rank?.score)}</Hl> va <Hl>{n1(b.rank?.score)}</Hl>
      </>
    ),
    footer: foot,
    body: (
      <div className="grid h-full grid-cols-12 gap-8">
        <div className="col-span-6 flex flex-col">
          <div className="mb-4 grid grid-cols-[minmax(0,1fr)_180px_180px] gap-4 text-[24px] font-semibold text-[var(--p-t1)]">
            <span />
            <span className="flex items-center justify-end gap-2 truncate">
              <Dot color={ca} size={12} /> {shortFaculty(a.name)}
            </span>
            <span className="flex items-center justify-end gap-2 truncate">
              <Dot color={cb} size={12} /> {shortFaculty(b.name)}
            </span>
          </div>
          <ul className="flex flex-col">
            {rows.map((r, i) => {
              const win = r.a !== null && r.b !== null && r.a !== r.b ? ((r.up ? r.a > r.b : r.a < r.b) ? "a" : "b") : null;
              const cell = (v: number | null, me: boolean) => (
                <span className="text-right text-[28px] tabular-nums" style={{ color: me ? C.t1 : C.t2, fontWeight: me ? 700 : 500 }}>
                  {me ? <span className="mr-2 text-[22px] text-[var(--p-good)]">✓</span> : null}
                  {r.f(v)}
                </span>
              );
              return (
                <li key={r.label} className="pa-in grid grid-cols-[minmax(0,1fr)_180px_180px] items-center gap-4 border-b py-4" style={{ borderColor: C.border, animationDelay: `${Math.min(i, 8) * 40}ms` }}>
                  <span className="text-[24px] text-[var(--p-t2)]">{r.label}</span>
                  {cell(r.a, win === "a")}
                  {cell(r.b, win === "b")}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="col-span-6 flex flex-col pl-8">
          <ChartTitle unit="talabalar soni">Kurslar bo&apos;yicha</ChartTitle>
          <Butterfly
            label="Ikki fakultet kurslar bo'yicha talabalar"
            fmt={nInt}
            left={{ label: shortFaculty(a.name), color: ca }}
            right={{ label: shortFaculty(b.name), color: cb }}
            rows={courses.map((k) => ({ key: k, label: cname(k), left: a.courses.find((c) => c.key === k)?.m.students ?? 0, right: b.courses.find((c) => c.key === k)?.m.students ?? 0 }))}
          />
        </div>
      </div>
    ),
  };
}

/* ═════════════ S11 · E'tibor talab qiladi (D) ═════════════ */
/** Matndagi to'liq fakultet nomlarini qisqa nomga almashtirish (§6.7). */
function shortenNames(d: PresentationDto, text: string | undefined): string | undefined {
  if (!text) return text;
  let out = text;
  const full = [...new Set([...d.faculties.map((f) => f.name), ...d.byFaculty.map((f) => f.name)])].sort((a, b) => b.length - a.length);
  for (const n of full) out = out.split(n).join(shortFaculty(n));
  return out;
}

function alertsSlide(d: PresentationDto, foot: string): Built {
  const xs = d.alerts.slice(0, 5);
  const items: Issue[] = xs.map((x) => ({ key: x.id, label: shortenNames(d, x.label ?? x.title)!, value: x.value ?? "", zone: (x.tone === "bad" ? "bad" : "warn") as Zone, sub: x.sub, action: shortenNames(d, x.action) }));
  return {
    id: "alerts",
    title: "E'tibor talab qiladi",
    eyebrow: "E'tibor talab qiladi",
    headline: (
      <>
        <Hl tone="bad">{xs.length}</Hl> ta masala qaror talab qiladi
      </>
    ),
    footer: `Qoidalar asosida avtomatik aniqlangan · ${foot}`,
    body: (
      <div className="grid h-full grid-cols-12 gap-8">
        <div className="col-span-8">
          <IssueList items={items} />
        </div>
        <div className="col-span-4 flex flex-col border-l pl-8" style={{ borderColor: C.border }}>
          <ChartTitle unit="davomat, %">Eng past guruhlar</ChartTitle>
          <ol className="flex flex-col">
            {d.attendance.bottomGroups.slice(0, 5).map((g, i) => (
              <li key={g.id} className="pa-in grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b py-3" style={{ borderColor: C.border, animationDelay: `${i * 40}ms` }}>
                <div className="min-w-0">
                  <p className="line-clamp-2 text-[22px] font-medium leading-tight text-[var(--p-t1)]" title={g.name}>
                    {g.name}
                  </p>
                  <p className="truncate py-0.5 text-[20px] leading-[1.3] text-[var(--p-t3)]" title={g.faculty ?? undefined}>
                    {shortFaculty(g.faculty)}
                  </p>
                </div>
                <span className="text-[28px] font-bold tabular-nums" style={{ color: zoneColor(zoneHigh(g.pct, 85, 75)) }}>
                  {n1(g.pct)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    ),
    tables: [{ caption: "E'tibor talab qiladiganlar", columns: ["Masala", "Qiymat", "Izoh", "Keyingi qadam"], rows: d.alerts.map((x) => [x.label ?? x.title, x.value ?? "", x.sub ?? x.text, x.action ?? ""]) }],
  };
}

/* ═════════════ S12 · Ijobiy jihatlar + ma'lumot holati (C) ═════════════ */
const POSITIVE_IDS = ["att", "acad-best", "gpa", "coverage", "kpi", "visits", "contract"];
function positivesOf(d: PresentationDto, hidden: { kpi: boolean; visits: boolean }) {
  return d.highlights
    .filter((x) => !(x.id === "visits" && hidden.visits) && !(x.id === "kpi" && hidden.kpi))
    .filter((x) => POSITIVE_IDS.includes(x.id) && (x.tone === "good" || (x.tone === "info" && x.id !== "contract")) && x.value)
    .sort((a, b) => POSITIVE_IDS.indexOf(a.id) - POSITIVE_IDS.indexOf(b.id))
    .slice(0, 4);
}

function statusSlide(d: PresentationDto, ctx: SlideContext, hidden: { kpi: boolean; visits: boolean }, foot: string): Built {
  const pos = positivesOf(d, hidden);
  const t = d.total;
  const first = d.byCourse.find((c) => /^1/.test(c.name));
  const q = qShort(d.quarter?.name);
  const status = [
    { key: "hemis", ok: !!ctx.syncedAt, name: "Kontingent va davomat (HEMIS)", detail: ctx.syncedAt ? `oxirgi sinxron: ${ctx.syncedAt}` : "sinxron vaqti noma'lum" },
    {
      key: "acad",
      ok: t.academicDebtors !== null,
      name: "Akademik natijalar",
      detail: t.academicDebtors !== null ? `${d.sources.closedYear ?? "—"} o'quv yili yakuni${first && first.m.academicKnown < MIN_BASE ? "; 1-kurs — birinchi sessiya natijalari hali yo'q" : ""}` : (d.notes.academic ?? "hisoblanmagan"),
    },
    { key: "contract", ok: t.contractDebt !== null, name: "Kontraktlar", detail: t.contractDebt !== null ? `${d.sources.contractYear ?? "—"} o'quv yili` : (d.notes.contracts ?? "sinxronlanmagan") },
    { key: "risk", ok: t.riskHigh !== null, name: "Xavf modeli", detail: d.sources.riskComputedAt ? `hisoblangan: ${dmy(d.sources.riskComputedAt)}` : (d.notes.risk ?? "hisoblanmagan") },
    { key: "kpi", ok: !hidden.kpi, name: "KPI natijalari", detail: hidden.kpi ? `${q} uchun hali hisoblanmagan — slayd ko'rsatilmadi` : `${nInt(d.kpi.evaluated)} / ${nInt(d.kpi.tutors)} tyutor baholangan` },
    {
      key: "visits",
      ok: !hidden.visits,
      name: "Tashriflar",
      detail: hidden.visits ? `${nInt(d.visits.count)} ta tashrif${d.visits.normPct === null ? ", norma belgilanmagan" : ""} — slayd ko'rsatilmadi` : `${nInt(d.visits.count)} ta tashrif`,
    },
    ...(d.tutors.livingPct !== null && d.tutors.livingPct < 50 ? [{ key: "living", ok: false, name: "Yashash joyi ma'lumoti", detail: `${pct1(d.tutors.livingPct)} talaba uchun to'ldirilgan` }] : []),
  ];
  return {
    id: "status",
    title: "Ijobiy jihatlar va ma'lumot holati",
    eyebrow: "Xulosa",
    headline: pos.length ? (
      <>
        <Hl tone="good">{pos.length}</Hl> ta ijobiy jihat; {status.filter((s) => !s.ok).length} ta manba to&apos;liq emas
      </>
    ) : (
      <>
        Ma&apos;lumot holati: {status.filter((s) => s.ok).length} / {status.length} manba tayyor
      </>
    ),
    footer: `Qoidalar asosida avtomatik aniqlangan · ${foot}`,
    body: (
      <div className="grid h-full grid-cols-12 gap-8">
        <div className="col-span-6 flex flex-col">
          <ChartTitle>Ijobiy jihatlar</ChartTitle>
          {pos.length ? <PositiveList items={pos.map((x) => ({ key: x.id, value: x.value!, text: upFirst(shortenNames(d, x.label ?? x.title)!) }))} /> : <p className="text-[24px] text-[var(--p-t3)]">Ijobiy siljish aniqlanmadi.</p>}
        </div>
        <div className="col-span-6 flex flex-col border-l pl-8" style={{ borderColor: C.border }}>
          <ChartTitle>Ma&apos;lumot holati</ChartTitle>
          <StatusList items={status} />
        </div>
      </div>
    ),
    tables: [{ caption: "Ma'lumot holati", columns: ["Manba", "Holat", "Izoh"], rows: status.map((s) => [s.name, s.ok ? "mavjud" : "yo'q", s.detail]) }],
  };
}

/* ───────── jadval yordamchisi ───────── */
function sliceTable(caption: string, xs: DSlice[]): TableSpec {
  return {
    caption,
    columns: ["Nomi", "Talabalar", "Qamrov", "Davomat", "Oldingi", "Akad. qarz", "GPA", "Kontrakt qarzi", "To'lov", "Qizil zona"],
    rows: xs.map((x) => [x.name, nInt(x.m.students), pct1(x.m.coveragePct), pct1(x.m.attendancePct), pct1(x.m.attendancePrevPct), pct1(x.m.academicDebtPct), n2(x.m.gpa), money(x.m.contractDebt), pct1(x.m.contractPaidPct), nInt(x.m.riskHigh)]),
  };
}

/** Slaydlar ro'yxati (faqat ma'lumotli slaydlar; raqamlash ko'rinadiganlar bo'yicha). */
export function buildSlides(d: PresentationDto, ctx: SlideContext): SlideDef[] {
  const order = facultyOrder(d.faculties.map((f) => f.id));
  const t = d.total;
  const period = d.quarter ? `${qShort(d.quarter.name)} (${dmy(d.quarter.startsOn)}–${dmy(d.quarter.endsOn)})` : "davr tanlanmagan";
  const foot = `${scopeText(d)} · ${period}`;
  const hidden = { kpi: d.kpi.evaluated === 0 || d.kpi.avg === null, visits: d.visits.count < 10 || d.visits.normPct === null };
  const { fem, male } = genders(d);

  const built: Built[] = [titleSlide(d, ctx, foot), contingentSlide(d, order, foot)];
  built[1]!.tables = [
    sliceTable("Fakultetlar", d.byFaculty),
    { caption: "Kurs × jins (talabalar soni)", columns: ["Kurs", fem?.name ?? "Ayol", male?.name ?? "Erkak"], rows: d.byCourse.filter((c) => c.key !== NONE_KEY).map((c) => [c.name, nInt(d.byCourseGender.find((x) => x.course === c.key && x.gender === fem?.key)?.n ?? 0), nInt(d.byCourseGender.find((x) => x.course === c.key && x.gender === male?.key)?.n ?? 0)]) },
    sliceTable("Kurslar", d.byCourse),
    sliceTable("Jins", d.byGender),
    sliceTable("Ta'lim shakli", d.byForm),
    sliceTable("To'lov shakli", d.byPayment),
  ];
  if (t.coveragePct !== null) built.push(coverageSlide(d, order, foot));
  if (d.tutors.active > 0) built.push(loadSlide(d, foot));
  if (t.attendancePct !== null) built.push(attendanceSlide(d, order, foot));
  if (t.academicDebtors !== null) built.push(academicSlide(d, order, foot));
  if (t.contractDebt !== null) built.push(contractSlide(d, order, foot));
  if (!hidden.visits) built.push(visitsSlide(d, order, foot));
  if (!hidden.kpi) built.push(kpiSlide(d, order, foot));
  if (d.leaders.tutors.length || d.ranking.some((r) => r.score !== null)) built.push(leadersSlide(d, order, foot));
  if (d.compare) built.push(compareSlide(d, order, foot));
  if (d.alerts.length) built.push(alertsSlide(d, foot));
  built.push(statusSlide(d, ctx, hidden, foot));

  const total = built.length;
  return built.map((s, i) => ({
    id: s.id,
    title: s.title,
    tables: s.tables ?? [],
    content:
      s.id === "title" ? (
        <TitleFrame s={s} total={total} />
      ) : (
        <SlideFrame eyebrow={s.eyebrow} headline={s.headline} no={i + 1} total={total} footer={s.footer}>
          {s.body}
        </SlideFrame>
      ),
  }));
}

function TitleFrame({ s, total }: { s: Built; total: number }) {
  return (
    <div className="absolute inset-0 flex flex-col px-[120px] pb-[120px] pt-[96px]">
      <p className="pa-in text-[20px] font-semibold uppercase leading-none tracking-[0.16em] text-[var(--p-accent)]">{s.eyebrow}</p>
      <p className="pa-in mt-[64px] text-[40px] font-medium leading-tight text-[var(--p-t2)]">{s.sub}</p>
      <h1 className="pa-in mt-5 max-w-[1600px] text-[72px] font-bold leading-[1.08] tracking-[-0.02em] text-[var(--p-t1)]">{s.headline}</h1>
      <div className="mt-auto pb-2">{s.body}</div>
      <SlideFooter no={1} total={total} text={s.footer} />
    </div>
  );
}
