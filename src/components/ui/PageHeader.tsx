import { cn } from "./cn";

/** Sahifa sarlavhasi (DESIGN §7.5, §8): sarlavha + tavsif/meta + amallar; ostida tablar. Server Component. */
export type PageHeaderProps = {
  title: React.ReactNode;
  description?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  /** `LinkTabs` / `Tabs` */
  tabs?: React.ReactNode;
  className?: string;
};

export function PageHeader({ title, description, meta, actions, tabs, className }: PageHeaderProps) {
  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-fg">{title}</h1>
          {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
          {meta ? <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-subtle">{meta}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {tabs}
    </div>
  );
}
