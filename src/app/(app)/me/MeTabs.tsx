import { LinkTabs } from "@/components/ui";

/** Tyutor kabineti tablari (UX §4.8, D-43): yo'l segmentlari. */
export function MeTabs({ value }: { value: "home" | "students" | "tasks" }) {
  return (
    <LinkTabs
      aria-label="Mening kabinetim"
      value={value}
      items={[
        { id: "home", label: "Bosh sahifa", href: "/me" },
        { id: "students", label: "Talabalarim", href: "/me/students" },
        { id: "visits", label: "Tashriflarim", href: "/visits" },
        { id: "tasks", label: "Vazifalar", href: "/me/tasks" },
      ]}
    />
  );
}
