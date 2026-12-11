/** Toshkent (UTC+5, yozgi vaqt yo'q) bo'yicha `datetime-local` qiymati "YYYY-MM-DDTHH:mm". */
export function tashkentLocal(d: Date | string): string {
  return new Date(new Date(d).getTime() + 5 * 3600_000).toISOString().slice(0, 16);
}
