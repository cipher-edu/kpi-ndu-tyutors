import { requirePageUser } from "@/server/auth";

/** D-131: ruxsat tekshiruvi `loading.tsx` (Suspense) dan YUQORIDA — ruxsatsiz rol oqim boshlanmasdan HTTP 404 oladi (tutors/[id] naqshi). */
export default async function GuardLayout({ children }: { children: React.ReactNode }) {
  await requirePageUser("kpi.incentives.read", "/kpi/incentives");
  return children;
}
