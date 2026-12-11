import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, buttonClasses } from "@/components/ui";

export const metadata: Metadata = { title: "Sahifa topilmadi" };

/** D-131: ilova ichidagi 404 (scope tashqarisi yoki mavjud bo'lmagan yozuv) — shell ichida, o'zbekcha (Next'ning inglizcha standarti o'rniga). */
export default function AppNotFound() {
  return (
    <EmptyState
      icon="search"
      title="Sahifa topilmadi"
      description="Yozuv mavjud emas, o'chirilgan yoki sizga ko'rish huquqi berilmagan."
      action={
        <Link href="/" className={buttonClasses({ size: "sm", variant: "primary" })}>
          Bosh sahifaga
        </Link>
      }
    />
  );
}
