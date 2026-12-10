/**
 * F3 · Sozlamalar mutatsiyalari (brauzer → `/api/v1`, ARCHITECTURE §9.1): `{data}` / `{error:{code,message,requestId}}`.
 * Origin tekshiruvi serverda (bir xil origin, cookie `same-origin`). B3 endpointlari hali yo'q bo'lsa — 404 → tushunarli xato.
 * Sir qiymati faqat shu yerda bir marta yuboriladi; javobda hech qachon qaytmaydi (`hint` keladi).
 */
import type { FeatureFlagKey, IntegrationDto, IntegrationKey, RoleCode, UserDetailDto, UserDto } from "./types";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; code: string; message: string; requestId?: string };

async function call<T>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`/api/v1${path}`, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json().catch(() => null)) as { data?: T; error?: { code?: string; message?: string; requestId?: string } } | null;
    if (res.ok && json && "data" in json) return { ok: true, data: json.data as T };
    const requestId = json?.error?.requestId ?? res.headers.get("x-request-id") ?? undefined;
    if (res.status === 404 && !json?.error) return { ok: false, status: 404, code: "NOT_IMPLEMENTED", message: "API hali ulanmagan (B3, Sprint 1).", requestId };
    return { ok: false, status: res.status, code: json?.error?.code ?? "INTERNAL", message: json?.error?.message ?? "Kutilmagan xato. Qayta urinib ko'ring.", requestId };
  } catch {
    return { ok: false, status: 0, code: "NETWORK", message: "Tarmoq xatosi. Ulanishni tekshiring." };
  }
}

export const settingsApi = {
  setFlag: (key: FeatureFlagKey, enabled: boolean, version: number) =>
    call<{ key: FeatureFlagKey; enabled: boolean; version: number; updatedAt: string }>("PUT", `/settings/feature-flags/${encodeURIComponent(key)}`, { enabled, version }),
  /** Sir yozish (faqat superadmin). Javob — sirsiz DTO. */
  putSecret: (key: IntegrationKey, value: string) => call<IntegrationDto>("PUT", `/settings/integrations/${key}`, { secret: value }),
  putClientId: (key: IntegrationKey, clientId: string) => call<IntegrationDto>("PUT", `/settings/integrations/${key}`, { clientId }),
  testIntegration: (key: IntegrationKey) => call<IntegrationDto>("POST", `/settings/integrations/${key}/test`),
  /** 202 `{jobId, deduped}` (navbat) yoki dev in-process `{jobId:null, executor:"inproc"}`; 409 `SYNC_BUSY`. */
  runSync: (resource: string, mode: "incremental" | "full") => call<{ jobId: string | null; deduped: boolean }>("POST", "/sync/run", { resource, mode }),
  /** docs/API.md §5 (B3, amalga oshirilgan). */
  getUser: (userId: string) => call<UserDetailDto>("GET", `/users/${encodeURIComponent(userId)}`),
  assignRole: (userId: string, body: { role: RoleCode; scopeKind: "global" | "faculty" | "self"; facultyId?: string | null; basisDoc?: string | null }) =>
    call<UserDto>("POST", `/users/${encodeURIComponent(userId)}/roles`, body),
  removeRole: (userId: string, roleId: string) => call<UserDto>("DELETE", `/users/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`),
  setUserStatus: (userId: string, status: "active" | "blocked", updatedAt: string) =>
    call<UserDto>("PATCH", `/users/${encodeURIComponent(userId)}`, { status, updatedAt }),
};
