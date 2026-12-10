/**
 * Audit/log uchun maxfiy kalitlarni yashirish (§12): `pass|secret|token|hash|salt|otp|api_key|passport_|pinfl|pin$`.
 * Toza modul (DB/Node importsiz).
 */
const SENSITIVE = /(pass|secret|token|hash|salt|otp|api_?key|passport_|pinfl|pin$|authorization|cookie)/i;

export const REDACTED = "[redacted]";

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE.test(key);
}

export function redact<T>(value: T, depth = 0): T {
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1)) as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = isSensitiveKey(k) ? REDACTED : redact(v, depth + 1);
  }
  return out as T;
}

/** URL query'dan maxfiy parametrlarni olib tashlaydi (HEMIS so'rov jurnali uchun). */
const SENSITIVE_QUERY = /^(passport_.*|tutor_pin|pinfl|pin|token|access_token|refresh_token|password|code|client_secret|state|code_verifier)$/i;

export function sanitizeEndpoint(pathWithQuery: string): string {
  const qi = pathWithQuery.indexOf("?");
  if (qi < 0) return pathWithQuery.slice(0, 300);
  const path = pathWithQuery.slice(0, qi);
  const params = new URLSearchParams(pathWithQuery.slice(qi + 1));
  const kept = new URLSearchParams();
  for (const [k, v] of params) kept.append(k, SENSITIVE_QUERY.test(k) ? "x" : v);
  const q = kept.toString();
  return (q ? `${path}?${q}` : path).slice(0, 300);
}
