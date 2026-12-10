import { Alert } from "@/components/ui";

/** Server Action natijasi (`?ok=` / `?err=`) — sahifa tepasida. Xabar faqat matn sifatida chiziladi. */
export function Flash({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.slice(0, 400);
  };
  const ok = one("ok");
  const err = one("err");
  if (err) return <Alert tone="danger" title="Amal bajarilmadi">{err}</Alert>;
  if (ok) return <Alert tone="success" role="status">{ok}</Alert>;
  return null;
}
