import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { getAssignContext } from "@/server/students/unassigned";
import { Alert, PageHeader, cn, controlClasses, formatNumber } from "@/components/ui";
import { assignUnassignedGroupAction } from "./actions";

export const metadata: Metadata = { title: "Guruhga tyutor biriktirish" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) || undefined;

const ERR: Record<string, string> = {
  input: "Guruh yoki tyutor tanlanmagan.",
  group: "Guruh topilmadi yoki ko'rish doirangizdan tashqarida.",
  tutor: "Tanlangan tyutor ro'yxatda yo'q (faol emas yoki doiradan tashqarida).",
  dup: "Guruh bu tyutorga allaqachon biriktirilgan.",
  assign: "Biriktirib bo'lmadi. Qayta urinib ko'ring.",
};

/** D-117: tyutorsiz guruhni tyutorga qo'lda biriktirish formasi (`tutors.manage`). */
export default async function AssignTutorPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const groupId = one(sp, "group") ?? "";
  const ctx = await requirePageUser("tutors.manage", `/students/unassigned/assign?group=${encodeURIComponent(groupId)}`);
  const ac = await getAssignContext(ctx, groupId);
  if (!ac) notFound();
  const backRaw = one(sp, "back") ?? "";
  const back = /^\/students\/unassigned(\?[^\s\\]*)?$/.test(backRaw) ? backRaw : "/students/unassigned?view=groups";
  const err = ERR[one(sp, "err") ?? ""];
  const { group: g, tutors } = ac;
  const same = tutors.filter((t) => t.sameFaculty);
  const other = tutors.filter((t) => !t.sameFaculty);
  const opt = (t: (typeof tutors)[number]) => (
    <option key={t.id} value={t.id}>
      {t.name} — {formatNumber(t.students)} talaba{t.students + g.unassigned > t.normMax ? " (me'yordan oshadi)" : ""}
      {t.sameFaculty ? "" : t.faculty ? ` · ${t.faculty}` : ""}
    </option>
  );

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <nav aria-label="Yo'l" className="text-sm text-muted">
        <Link href="/students/unassigned" className="hover:text-fg hover:underline">Tyutorsiz talabalar</Link> <span aria-hidden>›</span>{" "}
        <Link href={back} className="hover:text-fg hover:underline">Guruhlar</Link> <span aria-hidden>›</span> <span className="text-fg">{g.name}</span>
      </nav>
      <PageHeader title={`Tyutor biriktirish: ${g.name}`} description={[g.faculty, g.specialty, g.course].filter(Boolean).join(" · ")} />
      {err ? <Alert tone="danger">{err}</Alert> : null}
      <dl className="grid gap-3 rounded-card border border-line bg-surface p-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted">Faol talabalar</dt>
          <dd className="te-num text-lg font-semibold text-fg">{formatNumber(g.students)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Ulardan tyutorsiz</dt>
          <dd className="te-num text-lg font-semibold text-warning">{formatNumber(g.unassigned)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Hozirgi tyutor(lar)</dt>
          <dd className="text-fg">{g.tutors ?? "Yo'q (HEMIS'da tayinlanmagan)"}</dd>
        </div>
      </dl>
      <Alert tone="info">
        Biriktirish ERP&apos;da qo&apos;lda (manba: &quot;Qo&apos;lda&quot;) yoziladi va auditga tushadi; guruhning tyutorsiz talabalari darhol tanlangan tyutorga o&apos;tadi.
        HEMIS&apos;dagi tayinlov o&apos;zgarmaydi — doimiy yechim uchun HEMIS&apos;da ham guruhga tyutor tayinlang.
      </Alert>
      {tutors.length === 0 ? (
        <Alert tone="warning">Faol tyutor topilmadi.</Alert>
      ) : (
        <form action={assignUnassignedGroupAction} className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
          <input type="hidden" name="groupId" value={g.id} />
          <input type="hidden" name="back" value={back} />
          <label className="flex flex-col gap-1 text-xs text-muted">
            Tyutor
            <select name="tutorId" required defaultValue="" className={cn(controlClasses, "h-9 px-2.5 text-sm text-fg")}>
              <option value="" disabled>Tyutorni tanlang…</option>
              {same.length ? <optgroup label={`${g.faculty ?? "Shu fakultet"} tyutorlari`}>{same.map(opt)}</optgroup> : null}
              {other.length ? <optgroup label="Boshqa fakultetlar">{other.map(opt)}</optgroup> : null}
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm font-medium text-primary-fg hover:bg-primary-hover">Biriktirish</button>
            <Link href={back} className="inline-flex h-9 items-center rounded-control px-3 text-sm text-muted hover:text-fg">Bekor qilish</Link>
          </div>
        </form>
      )}
    </div>
  );
}
