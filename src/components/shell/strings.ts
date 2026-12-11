/**
 * Qobiq matnlari (uz / uz-Cyrl). Sof ma'lumot — server (`buildNav`, layout) va client (AppShell) ishlatadi.
 * Rol nomlari — ARCHITECTURE §5.1 UI nomlari.
 */
import type { Role } from "@/server/rbac";
import type { Locale } from "@/components/ui/strings";

const navUz = {
  me: "Mening kabinetim",
  groupGeneral: "Umumiy",
  dashboard: "Universitet dashboard",
  presentation: "Taqdimot",
  leadership: "Rahbariyat paneli",
  tutors: "Tyutorlar",
  students: "Talabalar",
  studentsUnassigned: "Tyutorsiz talabalar",
  monitoring: "Tyutor monitoringi",
  visits: "Tashriflar",
  visitsMine: "Tashriflarim",
  visitsRoute: "Bugungi marshrut",
  applications: "Arizalar monitoringi",
  applicationsMine: "Arizalarim",
  groupKpi: "KPI",
  kpiMy: "Dalillarim",
  kpiReview: "Tasdiqlash navbati",
  kpiFlags: "Modifikator flaglari",
  kpiAppeals: "E'tirozlar (yakuniy)",
  kpiResults: "Natijalar",
  kpiRating: "Reyting",
  kpiIncentives: "Rag'batlantirish",
  kpiContest: "\"Eng yaxshi tyutor\" tanlovi",
  kpiSurveys: "So'rovnomalar",
  kpiModels: "Modellar va mezonlar",
  kpiPeriods: "Davrlar",
  groupReports: "Hisobotlar",
  reports: "Hisobotlar",
  reportsMine: "Hisobotlarim",
  groupSystem: "Tizim",
  settings: "Sozlamalar",
  users: "Foydalanuvchilar",
  trash: "Savat",
  help: "Yordam va yo'riqnoma",
} as const;

export type NavLabelKey = keyof typeof navUz;

const navCyrl: Record<NavLabelKey, string> = {
  me: "Менинг кабинетим",
  groupGeneral: "Умумий",
  dashboard: "Университет дашборд",
  presentation: "Тақдимот",
  leadership: "Раҳбарият панели",
  tutors: "Тьюторлар",
  students: "Талабалар",
  studentsUnassigned: "Тьюторсиз талабалар",
  monitoring: "Тьютор мониторинги",
  visits: "Ташрифлар",
  visitsMine: "Ташрифларим",
  visitsRoute: "Бугунги маршрут",
  applications: "Аризалар мониторинги",
  applicationsMine: "Аризаларим",
  groupKpi: "KPI",
  kpiMy: "Далилларим",
  kpiReview: "Тасдиқлаш навбати",
  kpiFlags: "Модификатор флаглари",
  kpiAppeals: "Эътирозлар (якуний)",
  kpiResults: "Натижалар",
  kpiRating: "Рейтинг",
  kpiIncentives: "Рағбатлантириш",
  kpiContest: "\"Энг яхши тьютор\" танлови",
  kpiSurveys: "Сўровномалар",
  kpiModels: "Моделлар ва мезонлар",
  kpiPeriods: "Даврлар",
  groupReports: "Ҳисоботлар",
  reports: "Ҳисоботлар",
  reportsMine: "Ҳисоботларим",
  groupSystem: "Тизим",
  settings: "Созламалар",
  users: "Фойдаланувчилар",
  trash: "Сават",
  help: "Ёрдам ва йўриқнома",
};

const rolesUz: Record<Role, string> = {
  superadmin: "Superadmin",
  admin: "Administrator",
  leadership: "Rahbariyat",
  commission: "Komissiya a'zosi",
  commission_chair: "Komissiya raisi",
  prevention_inspector: "Profilaktika inspektori",
  dean: "Dekan",
  tutor: "Tyutor",
};
const rolesCyrl: Record<Role, string> = {
  superadmin: "Суперадмин",
  admin: "Администратор",
  leadership: "Раҳбарият",
  commission: "Комиссия аъзоси",
  commission_chair: "Комиссия раиси",
  prevention_inspector: "Профилактика инспектори",
  dean: "Декан",
  tutor: "Тьютор",
};

export type ShellStrings = {
  appName: string;
  orgName: string;
  home: string;
  mainNav: string;
  skipToContent: string;
  openMenu: string;
  menu: string;
  collapseSidebar: string;
  expandSidebar: string;
  themeDark: string;
  themeLight: string;
  language: string;
  notifications: (unread: number) => string;
  userMenu: string;
  roles: string;
  logout: string;
  lastSync: (when: string) => string;
  neverSynced: string;
  sync: {
    short: (time: string) => string;
    never: string;
    unknown: string;
    running: string;
    state: Record<"ok" | "partial" | "stale" | "failed" | "running" | "not_synced", string>;
    resources: (synced: number, total: number) => string;
    failed: string;
    stale: string;
    missing: string;
    open: string;
  };
  breadcrumb: string;
  nav: Record<NavLabelKey, string>;
  role: Record<Role, string>;
};

const uz: ShellStrings = {
  appName: "Tyutor ERP",
  orgName: "Navoiy davlat universiteti",
  home: "Bosh sahifa",
  mainNav: "Asosiy menyu",
  skipToContent: "Asosiy mazmunga o'tish",
  openMenu: "Menyuni ochish",
  menu: "Menyu",
  collapseSidebar: "Menyuni yig'ish",
  expandSidebar: "Menyuni yoyish",
  themeDark: "Qorong'i mavzu",
  themeLight: "Yorug' mavzu",
  language: "Til",
  notifications: (n) => (n > 0 ? `Bildirishnomalar, ${n} ta o'qilmagan` : "Bildirishnomalar"),
  userMenu: "Foydalanuvchi menyusi",
  roles: "Rollar",
  logout: "Chiqish",
  lastSync: (w) => `Ma'lumot yangilangan: ${w} (HEMIS)`,
  neverSynced: "HEMIS ma'lumoti hali sinxronlanmagan",
  sync: {
    short: (t) => `Oxirgi sinxron: ${t}`,
    never: "Sinxronlanmagan",
    unknown: "Sinxron holati noma'lum",
    running: "Sinxronlanmoqda…",
    state: {
      ok: "Barcha resurslar yangi",
      partial: "Ba'zi resurslar hali sinxronlanmagan",
      stale: "Ba'zi resurslar eskirgan",
      failed: "Oxirgi sinxronda xato",
      running: "Sinxron davom etmoqda",
      not_synced: "HEMIS ma'lumoti hali sinxronlanmagan",
    },
    resources: (a, b) => `${a} / ${b} resurs sinxronlangan`,
    failed: "Xato",
    stale: "Eskirgan",
    missing: "Sinxronlanmagan",
    open: "Sinxronlash sahifasini ochish",
  },
  breadcrumb: "Yo'l",
  nav: navUz,
  role: rolesUz,
};

const cyrl: ShellStrings = {
  appName: "Tyutor ERP",
  orgName: "Навоий давлат университети",
  home: "Бош саҳифа",
  mainNav: "Асосий меню",
  skipToContent: "Асосий мазмунга ўтиш",
  openMenu: "Менюни очиш",
  menu: "Меню",
  collapseSidebar: "Менюни йиғиш",
  expandSidebar: "Менюни ёйиш",
  themeDark: "Қоронғи мавзу",
  themeLight: "Ёруғ мавзу",
  language: "Тил",
  notifications: (n) => (n > 0 ? `Билдиришномалар, ${n} та ўқилмаган` : "Билдиришномалар"),
  userMenu: "Фойдаланувчи менюси",
  roles: "Роллар",
  logout: "Чиқиш",
  lastSync: (w) => `Маълумот янгиланган: ${w} (HEMIS)`,
  neverSynced: "HEMIS маълумоти ҳали синхронланмаган",
  sync: {
    short: (t) => `Охирги синхрон: ${t}`,
    never: "Синхронланмаган",
    unknown: "Синхрон ҳолати номаълум",
    running: "Синхронланмоқда…",
    state: {
      ok: "Барча ресурслар янги",
      partial: "Баъзи ресурслар ҳали синхронланмаган",
      stale: "Баъзи ресурслар эскирган",
      failed: "Охирги синхронда хато",
      running: "Синхрон давом этмоқда",
      not_synced: "HEMIS маълумоти ҳали синхронланмаган",
    },
    resources: (a, b) => `${a} / ${b} ресурс синхронланган`,
    failed: "Хато",
    stale: "Эскирган",
    missing: "Синхронланмаган",
    open: "Синхронлаш саҳифасини очиш",
  },
  breadcrumb: "Йўл",
  nav: navCyrl,
  role: rolesCyrl,
};

export const shellStringsFor = (l: Locale): ShellStrings => (l === "uz-Cyrl" ? cyrl : uz);
