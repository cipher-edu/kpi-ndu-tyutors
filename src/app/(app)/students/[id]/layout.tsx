import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { studentVisible } from "@/server/students/registry";

/**
 * S-W4-02 / I-W401: scope tekshiruvi `loading.tsx` (Suspense) dan YUQORIDA — oqim boshlanmasdan `notFound()`,
 * shuning uchun begona/mavjud bo'lmagan talaba sahifasi HTTP 404 qaytaradi (oldin 200 + "topilmadi"). Sahifa o'zi ham
 * `getStudentDetail` bilan qayta tekshiradi (chuqur himoya).
 */
export default async function StudentLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageUser("students.read", `/students/${id}`);
  if (!(await studentVisible(ctx, id))) notFound();
  return children;
}
