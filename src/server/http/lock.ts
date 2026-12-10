/** B3 · Optimistik qulf (§6 `version int`, §9.1: tahrirda `version` majburiy → aks holda 400, mos kelmasa 409). */
import { ConflictError, ValidationError } from "./errors";

export function assertVersion(expected: number | string | undefined | null, current: { version: number }): void {
  if (expected === undefined || expected === null || expected === "") {
    throw new ValidationError("Versiya ko'rsatilmagan", { version: "Majburiy" });
  }
  const exp = typeof expected === "number" ? expected : Number(expected);
  if (!Number.isInteger(exp) || exp < 0) throw new ValidationError("Versiya noto'g'ri", { version: "Butun son bo'lishi kerak" });
  if (exp !== current.version) throw new ConflictError(undefined, { currentVersion: current.version });
}

/** `If-Match: "3"` yoki `W/"3"` → 3. */
export function versionFromIfMatch(req: Request): number | undefined {
  const h = req.headers.get("if-match");
  if (!h) return undefined;
  const m = /^(?:W\/)?"?(\d{1,9})"?$/.exec(h.trim());
  return m ? Number(m[1]) : undefined;
}
