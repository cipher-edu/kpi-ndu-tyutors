import { requirePageUser } from "@/server/auth";

/** `/visits/[id]/edit` — faqat `visits.create` (tyutor); boshqa rollar HTTP 404 (`/visits/new` bilan bir xil). */
export default async function EditVisitLayout({ children }: { children: React.ReactNode }) {
  await requirePageUser("visits.create");
  return children;
}
