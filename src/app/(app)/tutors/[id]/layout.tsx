import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { tutorVisible } from "@/server/org/tutors";

/**
 * S-W4-02 / I-W401: scope tekshiruvi `loading.tsx` (Suspense) dan YUQORIDA — oqim boshlanmasdan `notFound()`,
 * shuning uchun begona/mavjud bo'lmagan tyutor sahifasi HTTP 404 qaytaradi. Ro'yxat skeleti `tutors/(list)/loading.tsx` da
 * (u `[id]` ni o'ramaydi). Sahifa o'zi ham `getTutor` bilan qayta tekshiradi (chuqur himoya).
 */
export default async function TutorLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageUser("tutors.read", `/tutors/${id}`);
  if (!(await tutorVisible(ctx, id))) notFound();
  return children;
}
