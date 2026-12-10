import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Yordam va yo'riqnoma" };

/** Statik yordam sahifasi (D-43, F1). To'liq matn — D2 (UX) tayyorlagach. */
export default function HelpPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Yordam va yo'riqnoma" description="Tyutor ERP'dan foydalanish bo'yicha qisqa yo'riqnoma." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Tizimga kirish">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
            <li>Xodimlar (rahbariyat, komissiya, dekanat) — &quot;HEMIS orqali kirish&quot; tugmasi bilan.</li>
            <li>Tyutorlar ham HEMIS orqali kirishi tavsiya etiladi; zaxira — HEMIS tyutor login va paroli.</li>
            <li>Rol berilmagan bo&apos;lsa, administrator tasdig&apos;ini kuting.</li>
          </ul>
        </Card>
        <Card title="Ma'lumot qayerdan keladi">
          <p className="text-sm text-muted">
            Talaba, guruh va tyutor ma&apos;lumotlari HEMIS&apos;dan fon rejimida sinxronlanadi. Oxirgi yangilanish vaqti sahifa pastida ko&apos;rsatiladi.
          </p>
        </Card>
        <Card title="Klaviatura">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt><kbd className="rounded-xs border border-line bg-surface-2 px-1.5 font-mono text-xs">[</kbd></dt>
            <dd className="text-muted">Menyuni yig&apos;ish / yoyish</dd>
            <dt><kbd className="rounded-xs border border-line bg-surface-2 px-1.5 font-mono text-xs">Esc</kbd></dt>
            <dd className="text-muted">Oyna yoki panelni yopish</dd>
            <dt><kbd className="rounded-xs border border-line bg-surface-2 px-1.5 font-mono text-xs">Enter</kbd></dt>
            <dd className="text-muted">Jadval qatorini ochish</dd>
          </dl>
        </Card>
      </div>
    </div>
  );
}
