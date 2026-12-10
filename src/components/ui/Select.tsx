import { cn } from "./cn";
import { Icon } from "./icons";
import { controlClasses, type ControlSize } from "./Input";

/*
 * Oddiy tanlov — native `<select>` (DESIGN §7.5): klaviatura, mobil picker, screen reader bepul.
 * Qidiruvli / ko'p tanlovli → `Combobox` (Sprint 1). Hook'siz.
 */

export type SelectOption = { value: string; label: string; disabled?: boolean };
export type SelectOptionGroup = { label: string; options: SelectOption[] };

export type SelectProps = Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "size" | "onChange" | "value" | "defaultValue"> & {
  options: (SelectOption | SelectOptionGroup)[];
  value?: string;
  defaultValue?: string;
  /** Qiymat (string). Native hodisa kerak bo'lsa `onChangeEvent`. */
  onChange?: (value: string) => void;
  onChangeEvent?: React.ChangeEventHandler<HTMLSelectElement>;
  /** Bo'sh qiymatli birinchi variant ("Tanlang…" / "Hammasi") */
  placeholder?: string;
  size?: ControlSize;
  invalid?: boolean;
  ref?: React.Ref<HTMLSelectElement>;
};

const h: Record<ControlSize, string> = { sm: "h-[var(--te-h-sm)] text-sm", md: "h-[var(--te-h-md)] text-sm", lg: "h-[var(--te-h-lg)] text-base" };

export function Select({ options, value, defaultValue, onChange, onChangeEvent, placeholder, size = "md", invalid, className, ...rest }: SelectProps) {
  return (
    <span className={cn("relative block", className)}>
      <select
        value={value}
        defaultValue={defaultValue}
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          onChangeEvent?.(e);
          onChange?.(e.target.value);
        }}
        className={cn(controlClasses, h[size], "cursor-pointer appearance-none truncate pl-2.5 pr-8")}
        {...rest}
      >
        {placeholder != null ? <option value="">{placeholder}</option> : null}
        {options.map((o) =>
          "options" in o ? (
            <optgroup key={o.label} label={o.label}>
              {o.options.map((x) => (
                <option key={x.value} value={x.value} disabled={x.disabled}>
                  {x.label}
                </option>
              ))}
            </optgroup>
          ) : (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ),
        )}
      </select>
      <Icon name="chevronDown" size={15} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-subtle" />
    </span>
  );
}
