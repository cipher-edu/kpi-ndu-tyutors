import { cn } from "./cn";
import { Icon, type IconName } from "./icons";

export type AlertTone = "info" | "success" | "warning" | "danger" | "neutral";

const toneCls: Record<AlertTone, string> = {
  info: "bg-info-soft border-info-line text-info-fg",
  success: "bg-success-soft border-success-line text-success-fg",
  warning: "bg-warning-soft border-warning-line text-warning-fg",
  danger: "bg-danger-soft border-danger-line text-danger-fg",
  neutral: "bg-neutral-soft border-neutral-line text-neutral-fg",
};
const toneIcon: Record<AlertTone, IconName> = { info: "info", success: "checkCircle", warning: "alert", danger: "xCircle", neutral: "info" };

export type AlertProps = {
  tone?: AlertTone;
  title?: React.ReactNode;
  children?: React.ReactNode;
  /** Tugma/havola (o'ngda) */
  action?: React.ReactNode;
  icon?: IconName;
  /** `danger` uchun standart `role="alert"`; statik matnda `"status"`/`"none"` bering. */
  role?: "alert" | "status" | "none";
  className?: string;
};

/** Sahifa ichidagi xabar (DESIGN §7.7). Server Component. */
export function Alert({ tone = "info", title, children, action, icon, role, className }: AlertProps) {
  const r = role ?? (tone === "danger" ? "alert" : "status");
  return (
    <div role={r === "none" ? undefined : r} className={cn("flex items-start gap-3 rounded-lg border px-3.5 py-3 text-sm", toneCls[tone], className)}>
      <Icon name={icon ?? toneIcon[tone]} size={18} className="mt-px" />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cn(title ? "mt-0.5" : undefined, "text-fg")}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0 self-center">{action}</div> : null}
    </div>
  );
}
