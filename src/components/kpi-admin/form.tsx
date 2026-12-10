import { cn, controlClasses } from "@/components/ui";

/* K2 formalar uchun kichik server-xavfsiz yordamchilar (native elementlar + UI kit klasslari). */

export const inputCls = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");

export function Field({ label, hint, children, className }: { label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("flex flex-col gap-1 text-xs text-muted", className)}>
      <span className="font-medium text-fg">{label}</span>
      {children}
      {hint ? <span className="text-2xs text-subtle">{hint}</span> : null}
    </label>
  );
}

export function Back({ value }: { value: string }) {
  return <input type="hidden" name="back" value={value} />;
}

export function Section({ title, description, actions, children, id }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <section className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4" aria-labelledby={id}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={id} className="text-sm font-semibold text-fg">{title}</h2>
          {description ? <p className="text-xs text-muted">{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

const fmtD = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : "—");
export const fmtDate = fmtD;

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const t = new Date(new Date(iso).getTime() + 5 * 3600_000).toISOString();
  return `${fmtD(t.slice(0, 10))} ${t.slice(11, 16)}`;
}
