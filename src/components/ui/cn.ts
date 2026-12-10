/** Klass nomlarini birlashtiradi, falsy qiymatlarni tashlab yuboradi. */
export function cn(...parts: Array<string | false | null | undefined | 0>): string {
  return parts.filter(Boolean).join(" ");
}
