"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button, cn, EmptyState, FilterChips, formatDateTime, formatRelative, Icon, Pagination, useToast, withQuery } from "@/components/ui";
import { KIND_META, NOTIFICATION_FILTERS, type NotificationList as List } from "./types";

/*
 * Bildirishnomalar ro'yxati (UX §4.1.4). Filtr va sahifa URL'da (`?filter=&unread=1&page=`), server qayta o'qiydi.
 * Ma'lumot — real hodisalar (B3 `server/notify`). O'qilgan qilish: `POST /api/v1/notifications/read {ids|all}` — faqat
 * `readTracking` bo'lsa (B3 `notifications` jadvali hali yo'q → tugma ko'rsatilmaydi, bildirishnoma hodisa hal bo'lguncha turadi).
 * Qator — havola (Enter/klik) + o'qilgan; o'qilmagan nuqta + sr-only "o'qilmagan".
 */

async function markRead(body: { ids: string[] } | { all: true }): Promise<boolean> {
  try {
    const res = await fetch("/api/v1/notifications/read", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function NotificationList({ data, filter, unreadOnly }: { data: List; filter: string | null; unreadOnly: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const { toast } = useToast();
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const tracking = data.readTracking;
  const isRead = (id: string, readAt: string | null) => !!readAt || readIds.has(id);
  const unreadLeft = data.items.filter((n) => !isRead(n.id, n.readAt)).length;
  const nav = (patch: Record<string, string | number | null>) => router.replace(withQuery(pathname, sp ?? "", { ...patch, page: 1 }), { scroll: false });

  const markAll = async () => {
    setBusy(true);
    const ok = await markRead({ all: true });
    setBusy(false);
    if (!ok) return toast({ tone: "danger", title: "O'qilgan qilib bo'lmadi", description: "Birozdan so'ng qayta urinib ko'ring." });
    setReadIds(new Set(data.items.map((n) => n.id)));
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <FilterChips
          label="Bildirishnoma turi"
          allLabel="Hammasi"
          multiple={false}
          options={NOTIFICATION_FILTERS.map((f) => ({ value: f.value, label: f.label }))}
          value={filter ? [filter] : []}
          onChange={(v) => nav({ filter: v[0] ?? null })}
        />
        {tracking ? (
          <label className="ml-1 inline-flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={unreadOnly} onChange={(e) => nav({ unread: e.target.checked ? "1" : null })} />
            Faqat o&apos;qilmagan
          </label>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {tracking ? (
            <Button size="sm" iconLeft="check" onClick={markAll} loading={busy} disabled={unreadLeft === 0}>
              Hammasini o&apos;qilgan qilish
            </Button>
          ) : (
            <span className="text-xs text-subtle">Bildirishnoma hodisa hal bo&apos;lguncha ko&apos;rinadi</span>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-card border border-line bg-surface">
        {data.items.length === 0 ? (
          filter || unreadOnly ? (
            <EmptyState variant="no-results" onClearFilters={() => router.replace(pathname, { scroll: false })} />
          ) : (
            <EmptyState icon="bell" title="Yangi bildirishnoma yo'q" description="SLA, qaytarilgan dalil va natijalar haqidagi xabarlar shu yerda paydo bo'ladi." />
          )
        ) : (
          <ul aria-label="Bildirishnomalar ro'yxati" className="divide-y divide-line-subtle">
            {data.items.map((n) => {
              const meta = KIND_META[n.kind] ?? KIND_META.system;
              const read = isRead(n.id, n.readAt);
              const content = (
                <>
                  <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", read ? "bg-transparent" : "bg-primary")} />
                  <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-sunken text-muted">
                    <Icon name={meta.icon} size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm", read ? "text-fg" : "font-semibold text-fg")}>
                      {!read ? <span className="te-sr-only">O&apos;qilmagan: </span> : null}
                      {n.title}
                    </span>
                    {n.body ? <span className="mt-0.5 block text-sm text-muted">{n.body}</span> : null}
                    <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-subtle">
                      <span>{meta.label}</span>
                      <span aria-hidden>·</span>
                      <time dateTime={n.createdAt} title={formatDateTime(n.createdAt)} suppressHydrationWarning>
                        {formatRelative(n.createdAt)}
                      </time>
                    </span>
                  </span>
                  {n.link ? <Icon name="chevronRight" size={16} className="mt-2 shrink-0 text-subtle" /> : null}
                </>
              );
              const cls = cn("flex items-start gap-3 px-4 py-3", !read && "bg-primary-soft/40");
              return (
                <li key={n.id}>
                  {n.link ? (
                    <Link
                      href={n.link}
                      className={cn(cls, "te-focus-inset hover:bg-hover")}
                      onClick={() => {
                        if (read || !tracking) return;
                        setReadIds((s) => new Set(s).add(n.id));
                        void markRead({ ids: [n.id] });
                      }}
                    >
                      {content}
                    </Link>
                  ) : (
                    <div className={cls}>{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {data.total > data.size ? <Pagination page={data.page} size={data.size} total={data.total} /> : null}
    </div>
  );
}
