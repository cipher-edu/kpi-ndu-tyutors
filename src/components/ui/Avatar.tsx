import { cn } from "./cn";

/*
 * Avatar (DESIGN §7.1): rasm bo'lmasa — initsiallar `bg-primary-soft`. HEMIS rasm URL — faqat proksi orqali (B3),
 * shuning uchun `src` faqat ichki yo'l bo'lishi kutiladi. `next/image` emas: o'lcham kichik, proksi o'zi kesadi.
 */
export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";
const sz: Record<AvatarSize, string> = { xs: "size-5 text-[9px]", sm: "size-7 text-2xs", md: "size-9 text-xs", lg: "size-14 text-lg", xl: "size-18 text-xl" };

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function Avatar({ name, src, size = "md", className }: { name: string; src?: string | null; size?: AvatarSize; className?: string }) {
  const cls = cn("inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-primary-soft font-semibold text-primary-soft-fg", sz[size], className);
  if (src && src.startsWith("/")) {
    // eslint-disable-next-line @next/next/no-img-element -- ichki proksi, kichik o'lcham
    return <img src={src} alt={name} className={cn(cls, "object-cover")} />;
  }
  return (
    <span className={cls} role="img" aria-label={name}>
      <span aria-hidden>{initials(name)}</span>
    </span>
  );
}
