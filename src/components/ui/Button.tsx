import Link from "next/link";
import { cn } from "./cn";
import { Icon, type IconName } from "./icons";
import { Spinner } from "./Spinner";

/*
 * Hook'siz — Server va Client Components'da ishlaydi. React 19: `ref` oddiy prop (forwardRef shart emas).
 * DESIGN §7.1: standart `secondary`, `type="button"`; sahifada bitta `primary`.
 */

export type ButtonVariant = "primary" | "secondary" | "ghost" | "soft" | "danger" | "danger-ghost" | "link";
export type ButtonSize = "xs" | "sm" | "md" | "lg";
export type ButtonShape = "rounded" | "pill";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-primary text-primary-fg hover:bg-primary-hover active:bg-primary-active shadow-xs",
  secondary: "bg-surface text-fg border border-line-strong hover:bg-hover active:bg-active",
  ghost: "text-fg hover:bg-hover active:bg-active",
  soft: "bg-primary-soft text-primary-soft-fg hover:bg-selected active:bg-active",
  danger: "bg-danger text-white dark:text-inverse hover:bg-danger-hover shadow-xs",
  "danger-ghost": "text-danger-fg hover:bg-danger-soft",
  link: "text-link underline-offset-2 hover:underline !h-auto !px-0",
};

const sizes: Record<ButtonSize, string> = {
  xs: "h-[var(--te-h-xs)] px-2 text-xs gap-1",
  sm: "h-[var(--te-h-sm)] px-2.5 text-sm gap-1.5",
  md: "h-[var(--te-h-md)] px-3 text-sm gap-1.5",
  lg: "h-[var(--te-h-lg)] px-4 text-base gap-2",
};
const squareSizes: Record<ButtonSize, string> = {
  xs: "size-[var(--te-h-xs)]",
  sm: "size-[var(--te-h-sm)]",
  md: "size-[var(--te-h-md)]",
  lg: "size-[var(--te-h-lg)]",
};
const iconSizes: Record<ButtonSize, number> = { xs: 13, sm: 14, md: 16, lg: 18 };

const base =
  "relative inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-colors duration-[var(--te-dur-fast)] disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:pointer-events-none aria-disabled:opacity-55";

/** Tugma klasslari — `Link`/`<a>` ni tugma ko'rinishida chizish uchun. */
export function buttonClasses(opts: { variant?: ButtonVariant; size?: ButtonSize; shape?: ButtonShape; fullWidth?: boolean } = {}): string {
  const { variant = "secondary", size = "md", shape = "rounded", fullWidth } = opts;
  return cn(base, shape === "pill" ? "rounded-full" : "rounded-md", variants[variant], sizes[size], fullWidth && "w-full");
}

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  shape?: ButtonShape;
  loading?: boolean;
  iconLeft?: IconName;
  iconRight?: IconName;
  fullWidth?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
};

export function Button({
  variant = "secondary",
  size = "md",
  shape = "rounded",
  loading,
  iconLeft,
  iconRight,
  fullWidth,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  const is = iconSizes[size];
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(buttonClasses({ variant, size, shape, fullWidth }), className)}
      {...rest}
    >
      {loading ? <Spinner size={is} /> : iconLeft ? <Icon name={iconLeft} size={is} /> : null}
      {children}
      {iconRight && !loading ? <Icon name={iconRight} size={is} /> : null}
    </button>
  );
}

export type ButtonLinkProps = Omit<React.ComponentProps<typeof Link>, "className"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  shape?: ButtonShape;
  iconLeft?: IconName;
  iconRight?: IconName;
  fullWidth?: boolean;
  className?: string;
};

/** Navigatsiya uchun tugma ko'rinishidagi havola (`next/link`). Amal emas — o'tish bo'lsa shuni ishlating. */
export function ButtonLink({ variant = "secondary", size = "md", shape, iconLeft, iconRight, fullWidth, className, children, ...rest }: ButtonLinkProps) {
  const is = iconSizes[size];
  return (
    <Link className={cn(buttonClasses({ variant, size, shape, fullWidth }), className)} {...rest}>
      {iconLeft ? <Icon name={iconLeft} size={is} /> : null}
      {children}
      {iconRight ? <Icon name={iconRight} size={is} /> : null}
    </Link>
  );
}

export type IconButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  icon: IconName;
  /** Kirish nomi (majburiy, DESIGN §4) — `aria-label` va native tooltip. */
  label: string;
  variant?: Exclude<ButtonVariant, "link">;
  size?: ButtonSize;
  shape?: ButtonShape;
  loading?: boolean;
  /** Kichik nuqta (yangi/o'qilmagan) — dekorativ; sonni `label` ichida ayting. */
  dot?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
};

export function IconButton({ icon, label, variant = "ghost", size = "md", shape = "rounded", loading, dot, className, disabled, type = "button", title, ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={title ?? label}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(base, "shrink-0", shape === "pill" ? "rounded-full" : "rounded-md", variants[variant], squareSizes[size], className)}
      {...rest}
    >
      {loading ? <Spinner size={iconSizes[size]} /> : <Icon name={icon} size={iconSizes[size]} />}
      {dot ? <span className="absolute right-1 top-1 size-2 rounded-full bg-danger ring-2 ring-surface" aria-hidden /> : null}
    </button>
  );
}
