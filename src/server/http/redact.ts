/** B3 · Log/xato matnlaridan sirlarni olib tashlash (§12, §15.7). Sof funksiya — http va jobs ishlatadi. */

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/(bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[redacted]"],
  [/([a-z][a-z0-9+.-]*:\/\/[^:/\s@]+:)[^@\s]+@/gi, "$1[redacted]@"],
  [/((?:pass(?:word)?|secret|token|api[_-]?key|pinfl|passport_[a-z]+|tutor_pin|client_secret)["']?\s*[:=]\s*["']?)[^"'\s,&}]+/gi, "$1[redacted]"],
  [/\b\d{14}\b/g, "[redacted-14]"], // PINFL ko'rinishidagi raqamlar
];

/** Log matnidan sirlarni olib tashlaydi (token, parol, ulanish satridagi parol, PINFL). */
export function redactSecrets(s: string): string {
  let out = s;
  for (const [re, rep] of SECRET_PATTERNS) out = out.replace(re, rep);
  return out;
}

