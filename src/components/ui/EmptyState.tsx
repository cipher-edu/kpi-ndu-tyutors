"use client";

import Link from "next/link";
import { Button, buttonClasses } from "./Button";
import { cn } from "./cn";
import { useUiStrings } from "./i18n";
import { Icon, type IconName } from "./icons";

/*
 * Bo'sh / natijasiz / xato / ruxsat yo'q / o'chirilgan holatlar (DESIGN §7.7, UX §3.2).
 * Matnlar berilmasa — UX standart matnlari (`strings.ts`). Client: standart matn locale'dan, `onRetry` funksiya.
 * Server Component'dan qayta urinish uchun `retryHref` bering (funksiya uzatib bo'lmaydi).
 */

export type EmptyVariant = "empty" | "no-results" | "forbidden" | "error" | "disabled";

const variantIcon: Record<EmptyVariant, IconName> = {
  empty: "inbox",
  "no-results": "search",
  forbidden: "lock",
  error: "alert",
  disabled: "circleDashed",
};

export type EmptyStateProps = {
  variant?: EmptyVariant;
  icon?: IconName;
  title?: React.ReactNode;
  description?: React.ReactNode;
  /** Asosiy amal (tugma/havola) */
  action?: React.ReactNode;
  /** Jadval/karta ichida — kichikroq */
  compact?: boolean;
  /** `error`: server `requestId` (kichik matnda) */
  requestId?: string;
  /** `error`: "Qayta urinish" (client) */
  onRetry?: () => void;
  /** `error`: "Qayta urinish" havola (server) */
  retryHref?: string;
  /** `no-results`: "Filtrlarni tozalash" */
  onClearFilters?: () => void;
  className?: string;
};

export function EmptyState({ variant = "empty", icon, title, description, action, compact, requestId, onRetry, retryHref, onClearFilters, className }: EmptyStateProps) {
  const t = useUiStrings();
  const isError = variant === "error";
  const defaults: Record<EmptyVariant, { title: string; description?: string }> = {
    empty: { title: t.emptyTitle, description: t.emptyDescription },
    "no-results": { title: t.noResultsTitle },
    forbidden: { title: t.forbiddenTitle, description: t.forbiddenDescription },
    error: { title: t.errorTitle },
    disabled: { title: t.disabledTitle },
  };
  const d = defaults[variant];
  const retry = onRetry ? (
    <Button size="sm" iconLeft="refresh" onClick={onRetry}>
      {t.retry}
    </Button>
  ) : retryHref ? (
    <Link href={retryHref} className={buttonClasses({ size: "sm" })}>
      {t.retry}
    </Link>
  ) : null;
  return (
    <div
      role={isError ? "alert" : undefined}
      className={cn(
        "flex flex-col items-center text-center",
        compact ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14",
        isError && "rounded-card border border-danger-line bg-danger-soft",
        className,
      )}
    >
      <span className={cn("grid place-items-center rounded-full", compact ? "size-10" : "size-12", isError ? "bg-surface text-danger-fg" : "bg-sunken text-muted")}>
        <Icon name={icon ?? variantIcon[variant]} size={compact ? 18 : 22} />
      </span>
      <div className="max-w-md">
        <p className={cn("font-semibold", compact ? "text-sm" : "text-base", isError ? "text-danger-fg" : "text-fg")}>{title ?? d.title}</p>
        {(description ?? d.description) ? <p className="mt-1 text-sm text-muted">{description ?? d.description}</p> : null}
        {isError && requestId ? <p className="te-num mt-1 text-xs text-subtle">{t.errorId(requestId)}</p> : null}
      </div>
      {action || retry || onClearFilters ? (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {retry}
          {onClearFilters ? (
            <Button size="sm" variant="ghost" iconLeft="x" onClick={onClearFilters}>
              {t.clearFilters}
            </Button>
          ) : null}
          {action}
        </div>
      ) : null}
    </div>
  );
}
