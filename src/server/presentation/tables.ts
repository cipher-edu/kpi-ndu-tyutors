/**
 * D-132 · Taqdimot bo'limlari jadval ko'rinishida (XLSX varaqlari / CSV bo'limlari, sahifadagi "jadval muqobili").
 * Sof funksiya (faqat DTO → qatorlar). Talaba ismlari yo'q; tyutor ismlari — faqat peshqadamlar va past norma ro'yxatida.
 */
import type { PresentationDto, Slice } from "./service";

export type CellKind = "text" | "int" | "num1" | "num2";
export type Section = { id: string; name: string; columns: { header: string; kind: CellKind; width?: number }[]; rows: (string | number | null)[][] };

const sliceCols = [
  { header: "Nomi", kind: "text" as const, width: 36 },
  { header: "Talabalar", kind: "int" as const },
  { header: "Tyutorga biriktirilgan", kind: "int" as const },
  { header: "Qamrov, %", kind: "num1" as const },
  { header: "Davomat, %", kind: "num1" as const },
  { header: "Davomat (oldingi chorak), %", kind: "num1" as const },
  { header: "Akad. qarzdorlar", kind: "int" as const },
  { header: "Akad. qarzdorlar, %", kind: "num1" as const },
  { header: "O'rtacha GPA", kind: "num2" as const },
  { header: "Kontrakt qarzdorlari", kind: "int" as const },
  { header: "Kontrakt qarzi, so'm", kind: "int" as const },
  { header: "Kontrakt to'lovi, %", kind: "num1" as const },
  { header: "Qizil zona (yuqori xavf)", kind: "int" as const },
];

const sliceRow = (s: Pick<Slice, "name" | "m">) => [
  s.name,
  s.m.students,
  s.m.assigned,
  s.m.coveragePct,
  s.m.attendancePct,
  s.m.attendancePrevPct,
  s.m.academicDebtors,
  s.m.academicDebtPct,
  s.m.gpa,
  s.m.contractDebtors,
  s.m.contractDebt,
  s.m.contractPaidPct,
  s.m.riskHigh,
];

export function presentationSections(d: PresentationDto): Section[] {
  const filters = [
    d.selectedFacultyName ? `Fakultet: ${d.selectedFacultyName}` : "Barcha fakultetlar (ruxsat doirasi)",
    d.course ? `Kurs: ${d.courseOptions.find((c) => c.id === d.course)?.name ?? d.course}` : null,
    d.gender ? `Jins: ${d.genderOptions.find((c) => c.id === d.gender)?.name ?? d.gender}` : null,
  ]
    .filter(Boolean)
    .join("; ");
  const out: Section[] = [
    {
      id: "summary",
      name: "Umumiy",
      columns: [
        { header: "Ko'rsatkich", kind: "text", width: 44 },
        { header: "Qiymat", kind: "text", width: 40 },
      ],
      rows: [
        ["Davr", d.quarter?.name ?? "—"],
        ["Filtr", filters],
        ["Faol talabalar", d.total.students],
        ["Faol tyutorlar", d.tutors.active],
        ["Tyutor qamrovi, %", d.total.coveragePct],
        ["Tyutorsiz talabalar", d.total.unassigned],
        ["O'rtacha davomat, %", d.total.attendancePct],
        ["Akademik qarzdorlar", d.total.academicDebtors],
        ["O'rtacha GPA", d.total.gpa],
        ["Kontrakt qarzi, so'm", d.total.contractDebt],
        ["Tashriflar (chorak)", d.visits.count],
        ["Tashrif normasi bajarilishi, %", d.visits.normPct],
        ["KPI o'rtacha ball", d.kpi.avg ?? d.kpi.note ?? "hisoblanmagan"],
        ["Qizil zona (yuqori xavf)", d.total.riskHigh],
        ["Yaratilgan", d.generatedAt],
        ["Manba", "Lokal baza (HEMIS sinxroni + ERP yozuvlari); talaba ismlari kiritilmagan"],
      ].map((r) => r.map((v) => (v === null || v === undefined ? "—" : typeof v === "number" ? String(v) : v))),
    },
    { id: "faculty", name: "Fakultetlar", columns: sliceCols, rows: d.byFaculty.map(sliceRow) },
    { id: "course", name: "Kurslar", columns: sliceCols, rows: d.byCourse.map(sliceRow) },
    { id: "gender", name: "Jins", columns: sliceCols, rows: d.byGender.map(sliceRow) },
    { id: "form", name: "Ta'lim shakli", columns: sliceCols, rows: d.byForm.map(sliceRow) },
    { id: "payment", name: "To'lov shakli", columns: sliceCols, rows: d.byPayment.map(sliceRow) },
    {
      id: "tutors",
      name: "Tyutorlar",
      columns: [
        { header: "Fakultet", kind: "text", width: 36 },
        { header: "Tyutorlar", kind: "int" },
        { header: "Talabalar", kind: "int" },
        { header: "Tyutorsiz talabalar", kind: "int" },
      ],
      rows: d.tutors.byFaculty.map((r) => [r.name, r.tutors, r.students, r.unassigned]),
    },
    {
      id: "groups",
      name: "Davomat guruhlar",
      columns: [
        { header: "Ro'yxat", kind: "text", width: 14 },
        { header: "Guruh", kind: "text", width: 22 },
        { header: "Fakultet", kind: "text", width: 36 },
        { header: "Talabalar", kind: "int" },
        { header: "Davomat, %", kind: "num1" },
      ],
      rows: [...d.attendance.topGroups.map((g) => ["Eng yuqori", g.name, g.faculty, g.students, g.pct]), ...d.attendance.bottomGroups.map((g) => ["Eng past", g.name, g.faculty, g.students, g.pct])],
    },
    {
      id: "visits",
      name: "Tashriflar",
      columns: [
        { header: "Fakultet", kind: "text", width: 36 },
        { header: "Tashriflar", kind: "int" },
        { header: "Qabul qilingan", kind: "int" },
        { header: "Norma bajarilishi, %", kind: "num1" },
      ],
      rows: d.visits.byFaculty.map((r) => [r.name, r.count, r.approved, r.normPct]),
    },
    {
      id: "kpi",
      name: "Fakultetlar reytingi",
      columns: [
        { header: "O'rin", kind: "int" },
        { header: "Fakultet", kind: "text", width: 36 },
        { header: "Reyting balli", kind: "num1" },
        { header: "KPI o'rtacha", kind: "num2" },
        { header: "Baholangan tyutorlar", kind: "int" },
        { header: "Tashrif normasi, %", kind: "num1" },
      ],
      rows: d.ranking.map((r) => [r.rank, r.name, r.score, r.kpiAvg, r.kpiN, r.visitPct]),
    },
    {
      id: "leaders",
      name: "Peshqadamlar",
      columns: [
        { header: "O'rin", kind: "int" },
        { header: "Tyutor", kind: "text", width: 40 },
        { header: "Fakultet", kind: "text", width: 36 },
        { header: "Talabalar", kind: "int" },
        { header: d.leaders.basis === "kpi" ? "KPI ball" : "Kompozit indeks", kind: "num1" },
      ],
      rows: d.leaders.tutors.map((t, i) => [i + 1, t.name, t.faculty, t.students, t.value]),
    },
    {
      id: "insights",
      name: "Xulosalar",
      columns: [
        { header: "Turi", kind: "text", width: 24 },
        { header: "Sarlavha", kind: "text", width: 50 },
        { header: "Izoh", kind: "text", width: 80 },
      ],
      rows: [...d.highlights.map((x) => ["E'tiborli jihat", x.title, x.text]), ...d.alerts.map((x) => ["E'tibor talab qiladi", x.title, x.text])],
    },
  ];
  if (d.tutors.unassignedGroupsTop.length)
    out.push({
      id: "unassigned-groups",
      name: "Tyutorsiz guruhlar",
      columns: [
        { header: "Guruh", kind: "text", width: 22 },
        { header: "Fakultet", kind: "text", width: 36 },
        { header: "Kurs", kind: "text", width: 12 },
        { header: "Talabalar", kind: "int" },
        { header: "Tyutorsiz", kind: "int" },
      ],
      rows: d.tutors.unassignedGroupsTop.map((g) => [g.name, g.faculty, g.course, g.students, g.unassigned]),
    });
  return out;
}
