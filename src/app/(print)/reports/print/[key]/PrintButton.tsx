"use client";

import { Button } from "@/components/ui";

/** Brauzer chop etish oynasi ("PDF sifatida saqlash" — shu yerdan). */
export function PrintButton() {
  return (
    <Button variant="primary" size="sm" iconLeft="download" onClick={() => window.print()}>
      Chop etish / PDF
    </Button>
  );
}
