import { Card, formatDateTime } from "@/components/ui";
import { FeatureSwitch } from "./FeatureSwitch";
import { FLAG_GROUPS, FLAG_META } from "./labels";
import type { FeatureFlagDto } from "./types";

/** Funksiya kalitlari (UX §4.11.1, ARCHITECTURE §14) — guruhlangan switchlar. Server Component; switchlar client oroli. */
export function FeaturesView({ flags, canManage }: { flags: FeatureFlagDto[]; canManage: boolean }) {
  const byKey = new Map(flags.map((f) => [f.key, f]));
  return (
    <div className="flex flex-col gap-4">
      {FLAG_GROUPS.map((g) => (
        <Card key={g.id} title={g.title} padding="none">
          <ul className="m-0 list-none p-0">
            {g.flags.map((key) => {
              const f = byKey.get(key);
              const meta = FLAG_META[key];
              const descId = `flag-${key.replace(/\./g, "-")}-desc`;
              return (
                <li key={key} className="flex flex-col gap-2 border-t border-line-subtle px-4 py-3 first:border-t-0 sm:flex-row sm:items-center sm:gap-4 md:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-sm font-medium text-fg">
                      {meta.label}
                      <code className="font-mono text-2xs font-normal text-subtle">{key}</code>
                    </p>
                    <p id={descId} className="m-0 mt-0.5 text-xs text-muted">
                      {meta.description}
                    </p>
                  </div>
                  <span className="text-2xs text-subtle sm:w-40 sm:text-right">
                    {f?.updatedAt ? `${formatDateTime(f.updatedAt)}${f.updatedBy ? ` · ${f.updatedBy}` : ""}` : "o'zgartirilmagan"}
                  </span>
                  {f ? (
                    <FeatureSwitch flagKey={key} label={meta.label} initial={f.enabled} version={f.version} danger={meta.danger} disabled={!canManage} describedBy={descId} />
                  ) : (
                    <span className="text-xs text-subtle">bazada yo&apos;q</span>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
      <Card id="maintenance" title="Texnik xizmat" subtitle="Faqat superadmin · Sprint 3" className="border-danger-line">
        <p className="m-0 text-sm text-muted">Texnik xizmat rejimi (xabar matni, taxminiy tugash vaqti) — <code className="font-mono text-xs">app_settings.maintenance</code>. Boshqaruv Sprint 3 da qo&apos;shiladi.</p>
      </Card>
    </div>
  );
}
