import { requirePageUser } from "@/server/auth";

/**
 * Ruxsat (`visits.create`, faqat tyutor) tekshiruvi sahifa oqimidan oldin — ruxsatsiz rol HTTP 404 oladi (S-W4-02 / I-W401 namunasi).
 * Sahifa o'zi ham `requirePageUser` bilan qayta tekshiradi.
 */
export default async function NewVisitLayout({ children }: { children: React.ReactNode }) {
  await requirePageUser("visits.create", "/visits/new");
  return children;
}
