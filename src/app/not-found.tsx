import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Sahifa topilmadi" };

/** D-131: ilova tashqarisidagi 404 — o'zbekcha (Next'ning inglizcha standarti o'rniga). */
export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-bg p-6 text-center text-fg">
      <div className="flex max-w-md flex-col items-center gap-3">
        <p className="te-num text-4xl font-semibold text-muted">404</p>
        <h1 className="text-xl font-semibold">Sahifa topilmadi</h1>
        <p className="text-sm text-muted">Havola noto&apos;g&apos;ri yoki muddati o&apos;tgan bo&apos;lishi mumkin.</p>
        <Link href="/" className="text-sm font-medium text-link underline-offset-2 hover:underline">
          Bosh sahifaga
        </Link>
      </div>
    </main>
  );
}
