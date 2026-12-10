import { cn } from "./cn";
import { Icon, type IconName } from "./icons";

/*
 * Forma boshqaruvlari (DESIGN §7.5, karvon API). Hook'siz — Server/Client'da ishlaydi.
 * Chegara `border-line-strong` (≥ 3:1), fokus — `ring` + 25% halqa; xato `aria-invalid` → danger chegara.
 */

export type ControlSize = "sm" | "md" | "lg";
const h: Record<ControlSize, string> = { sm: "h-[var(--te-h-sm)] text-sm", md: "h-[var(--te-h-md)] text-sm", lg: "h-[var(--te-h-lg)] text-base" };

export const controlClasses =
  "w-full rounded-md border border-line-strong bg-surface text-fg placeholder:text-subtle transition-[border-color,box-shadow] duration-[var(--te-dur-fast)] " +
  "focus-visible:outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25 " +
  "aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:ring-danger/25 " +
  "disabled:cursor-not-allowed disabled:bg-sunken disabled:text-disabled read-only:bg-surface-2";

export type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> & {
  size?: ControlSize;
  iconLeft?: IconName;
  /** O'ngdagi qo'shimcha (birlik, tugma) */
  end?: React.ReactNode;
  invalid?: boolean;
  ref?: React.Ref<HTMLInputElement>;
};

export function Input({ size = "md", iconLeft, end, invalid, className, ...rest }: InputProps) {
  const input = (
    <input
      aria-invalid={invalid || rest["aria-invalid"] || undefined}
      className={cn(controlClasses, h[size], iconLeft ? "pl-8" : "pl-2.5", end ? "pr-9" : "pr-2.5", !iconLeft && !end && className)}
      {...rest}
    />
  );
  if (!iconLeft && !end) return input;
  return (
    <span className={cn("relative block", className)}>
      {iconLeft ? <Icon name={iconLeft} size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-subtle" /> : null}
      {input}
      {end ? <span className="absolute inset-y-0 right-1 flex items-center text-sm text-subtle">{end}</span> : null}
    </span>
  );
}

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean; ref?: React.Ref<HTMLTextAreaElement> };

export function Textarea({ invalid, className, rows = 3, ...rest }: TextareaProps) {
  return <textarea rows={rows} aria-invalid={invalid || undefined} className={cn(controlClasses, "min-h-20 px-2.5 py-2 text-sm", className)} {...rest} />;
}

/** `FieldRow` boshqaruvga uzatadigan a11y atributlari. */
export type FieldControlProps = { id: string; "aria-describedby"?: string; "aria-invalid"?: true; required?: boolean };

export type FieldRowProps = {
  /** Boshqaruv id'si (majburiy — label ↔ control bog'lanishi; `useId()` client'da). */
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  optional?: boolean;
  layout?: "top" | "side";
  /** Render-prop (tavsiya): `{(p) => <Input {...p} />}` — aria avtomatik. Oddiy children bo'lsa id/aria'ni o'zingiz qo'ying. */
  children: React.ReactNode | ((p: FieldControlProps) => React.ReactNode);
  className?: string;
  /** "majburiy"/"ixtiyoriy" sr-matni (locale) */
  requiredText?: string;
  optionalText?: string;
};

export function FieldRow({ id, label, hint, error, required, optional, layout = "top", children, className, requiredText = "majburiy", optionalText = "ixtiyoriy" }: FieldRowProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const describedBy = [errId, hintId].filter(Boolean).join(" ") || undefined;
  const control =
    typeof children === "function" ? children({ id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined, required: required || undefined }) : children;
  return (
    <div className={cn(layout === "side" ? "grid gap-1.5 sm:grid-cols-[200px_1fr] sm:items-start sm:gap-4" : "flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className={cn("text-sm font-medium text-fg", layout === "side" && "sm:pt-1.5")}>
        {label}
        {required ? (
          <>
            <span aria-hidden className="ml-0.5 text-danger-fg">
              *
            </span>
            <span className="te-sr-only"> ({requiredText})</span>
          </>
        ) : optional ? (
          <span className="ml-1 text-xs font-normal text-subtle">({optionalText})</span>
        ) : null}
      </label>
      <div className="min-w-0">
        {control}
        {error ? (
          <p id={errId} className="mt-1 flex items-center gap-1 text-xs text-danger-fg">
            <Icon name="alert" size={12} />
            {error}
          </p>
        ) : null}
        {hint ? (
          <p id={hintId} className="mt-1 text-xs text-subtle">
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}
