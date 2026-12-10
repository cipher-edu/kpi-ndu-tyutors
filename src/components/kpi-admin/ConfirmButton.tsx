"use client";
import { Button, type ButtonProps } from "@/components/ui";

/** Xavfli amal: brauzer tasdig'i, so'ng forma yuboriladi. */
export function ConfirmButton({ confirm, ...rest }: ButtonProps & { confirm: string }) {
  return (
    <Button
      type="submit"
      {...rest}
      onClick={(e) => {
        if (!window.confirm(confirm)) e.preventDefault();
      }}
    />
  );
}
