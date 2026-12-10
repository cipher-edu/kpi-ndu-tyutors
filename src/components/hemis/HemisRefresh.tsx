/** H1 — profil sarlavhasidagi "HEMIS'dan yangilash" (Server Component): ruxsat bo'lmasa — hech narsa ko'rsatilmaydi. */
import "server-only";
import { lastRefreshAt, type RefreshEntity, type RefreshResult } from "@/server/sync/refresh-one";
import { HemisRefreshButton } from "./HemisRefreshButton";

export async function HemisRefresh({
  entity,
  id,
  allowed,
  action,
}: {
  entity: RefreshEntity;
  id: string;
  allowed: boolean;
  action: (prev: RefreshResult | null, form: FormData) => Promise<RefreshResult>;
}) {
  if (!allowed) return null;
  const last = await lastRefreshAt(entity, id, true).catch(() => null);
  return <HemisRefreshButton action={action} id={id} lastAt={last ? last.toISOString() : null} />;
}
