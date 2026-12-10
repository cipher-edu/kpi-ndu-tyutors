/**
 * UI kit matnlari (DESIGN §7: `ui/strings.ts`). Komponentlar matnni qattiq yozmaydi — shu lug'atdan o'qiydi.
 * Sof ma'lumot (client direktivasiz) — Server Components `uiStringsFor(locale)` ni to'g'ridan-to'g'ri chaqiradi;
 * client komponentlar `useUiStrings()` (`i18n.tsx`). Provider faqat `locale` oladi (funksiyali lug'at serializatsiya qilinmaydi).
 */
export type Locale = "uz" | "uz-Cyrl";
export const LOCALES: readonly Locale[] = ["uz", "uz-Cyrl"];
export const LANG_COOKIE = "te_lang";
export const isLocale = (v: unknown): v is Locale => v === "uz" || v === "uz-Cyrl";
/** `<html lang>` qiymati (BCP 47). */
export const htmlLang = (l: Locale) => (l === "uz-Cyrl" ? "uz-Cyrl" : "uz-Latn");

export type UiStrings = {
  close: string;
  cancel: string;
  confirm: string;
  save: string;
  loading: string;
  retry: string;
  errorTitle: string;
  errorId: (id: string) => string;
  emptyTitle: string;
  emptyDescription: string;
  noResultsTitle: string;
  clearFilters: string;
  forbiddenTitle: string;
  forbiddenDescription: string;
  disabledTitle: string;
  selectPlaceholder: string;
  required: string;
  optional: string;
  sortAsc: string;
  sortDesc: string;
  sortNone: string;
  all: string;
  notifications: string;
  dismiss: string;
  zone: { good: string; warn: string; bad: string; none: string };
  /** DataTable / Pagination / grafiklar (UI kit 2-qism) */
  table: {
    search: string;
    clearSearch: string;
    results: (n: string) => string;
    columns: string;
    density: string;
    densityComfortable: string;
    densityCompact: string;
    exportCsv: string;
    pagination: string;
    range: (from: string, to: string, total: string) => string;
    perPage: string;
    prev: string;
    next: string;
    page: (n: number) => string;
  };
  chart: { chart: string; table: string; view: string; other: string; total: string; share: string };
};

export const uiStringsUz: UiStrings = {
  close: "Yopish",
  cancel: "Bekor qilish",
  confirm: "Tasdiqlash",
  save: "Saqlash",
  loading: "Yuklanmoqda…",
  retry: "Qayta urinish",
  errorTitle: "Ma'lumotni yuklab bo'lmadi",
  errorId: (id) => `ID: ${id}`,
  emptyTitle: "Hozircha ma'lumot yo'q",
  emptyDescription: "HEMIS sinxronlashidan keyin paydo bo'ladi.",
  noResultsTitle: "Hech narsa topilmadi",
  clearFilters: "Filtrlarni tozalash",
  forbiddenTitle: "Bu bo'limga kirish huquqingiz yo'q",
  forbiddenDescription: "Kerak bo'lsa administratorga murojaat qiling.",
  disabledTitle: "Bu funksiya hozircha o'chirilgan",
  selectPlaceholder: "Tanlang…",
  required: "majburiy",
  optional: "ixtiyoriy",
  sortAsc: "o'sish bo'yicha saralangan",
  sortDesc: "kamayish bo'yicha saralangan",
  sortNone: "saralanmagan",
  all: "Hammasi",
  notifications: "Bildirishnomalar",
  dismiss: "Yopish",
  zone: { good: "yaxshi", warn: "o'rta", bad: "yomon", none: "ma'lumot yo'q" },
  table: {
    search: "Qidirish…",
    clearSearch: "Qidiruvni tozalash",
    results: (n) => `${n} ta natija`,
    columns: "Ustunlar",
    density: "Zichlik",
    densityComfortable: "Standart",
    densityCompact: "Ixcham",
    exportCsv: "CSV yuklab olish",
    pagination: "Sahifalash",
    range: (f, t, n) => `${f}–${t} / ${n}`,
    perPage: "Sahifada",
    prev: "Oldingi sahifa",
    next: "Keyingi sahifa",
    page: (n) => `${n}-sahifa`,
  },
  chart: { chart: "Grafik", table: "Jadval", view: "Ko'rinish", other: "Boshqa", total: "Jami", share: "Ulush" },
};

/** Kirill (Ўзб) — Sprint 3 da to'liq tekshiriladi (D2). */
export const uiStringsCyrl: UiStrings = {
  close: "Ёпиш",
  cancel: "Бекор қилиш",
  confirm: "Тасдиқлаш",
  save: "Сақлаш",
  loading: "Юкланмоқда…",
  retry: "Қайта уриниш",
  errorTitle: "Маълумотни юклаб бўлмади",
  errorId: (id) => `ID: ${id}`,
  emptyTitle: "Ҳозирча маълумот йўқ",
  emptyDescription: "HEMIS синхронлашидан кейин пайдо бўлади.",
  noResultsTitle: "Ҳеч нарса топилмади",
  clearFilters: "Филтрларни тозалаш",
  forbiddenTitle: "Бу бўлимга кириш ҳуқуқингиз йўқ",
  forbiddenDescription: "Керак бўлса администраторга мурожаат қилинг.",
  disabledTitle: "Бу функция ҳозирча ўчирилган",
  selectPlaceholder: "Танланг…",
  required: "мажбурий",
  optional: "ихтиёрий",
  sortAsc: "ўсиш бўйича сараланган",
  sortDesc: "камайиш бўйича сараланган",
  sortNone: "сараланмаган",
  all: "Ҳаммаси",
  notifications: "Билдиришномалар",
  dismiss: "Ёпиш",
  zone: { good: "яхши", warn: "ўрта", bad: "ёмон", none: "маълумот йўқ" },
  table: {
    search: "Қидириш…",
    clearSearch: "Қидирувни тозалаш",
    results: (n) => `${n} та натижа`,
    columns: "Устунлар",
    density: "Зичлик",
    densityComfortable: "Стандарт",
    densityCompact: "Ихчам",
    exportCsv: "CSV юклаб олиш",
    pagination: "Саҳифалаш",
    range: (f, t, n) => `${f}–${t} / ${n}`,
    perPage: "Саҳифада",
    prev: "Олдинги саҳифа",
    next: "Кейинги саҳифа",
    page: (n) => `${n}-саҳифа`,
  },
  chart: { chart: "График", table: "Жадвал", view: "Кўриниш", other: "Бошқа", total: "Жами", share: "Улуш" },
};

export const uiStringsFor = (l: Locale): UiStrings => (l === "uz-Cyrl" ? uiStringsCyrl : uiStringsUz);
