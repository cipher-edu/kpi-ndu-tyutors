import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { Badge, EmptyState, PageHeader, cn, controlClasses } from "@/components/ui";
import { loadFaculties, loadUsers } from "@/components/settings/api.server";
import type { RoleCode } from "@/components/settings/types";
import { UsersView } from "@/components/settings/UsersView";
import { canAssignRole, hasPermission, requirePageUser } from "@/server/auth";
import { addStaffUserAction } from "./actions";

export const metadata: Metadata = { title: "Foydalanuvchilar va rollar" };
export const dynamic = "force-dynamic";

const D61_SUPER_ONLY: readonly RoleCode[] = ["admin", "commission_chair"];
const ASSIGNABLE: RoleCode[] = ["admin", "leadership", "commission", "commission_chair", "prevention_inspector", "dean", "tutor"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Row = Record<string, unknown>;
const rowsOf = (r: unknown) => ((r as { rows?: Row[] }).rows ?? (r as Row[]));

/** employeeId → lavozim, bo'lim, tyutormi (foydalanuvchilar ro'yxati uchun). */
async function staffMap(ids: string[]) {
  if (!ids.length) return {};
  const r = rowsOf(
    await db.execute(sql`select e.id, e.staff_position_name as pos, d.name->>'uz' as dep, exists (select 1 from tutors t where t.employee_id = e.id and t.active) as tutor
      from employees e left join departments d on d.id = e.department_id where e.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`),
  );
  return Object.fromEntries(r.map((x) => [String(x.id), { position: (x.pos as string | null) ?? null, department: (x.dep as string | null) ?? null, isTutor: x.tutor === true }]));
}

/** HEMIS xodimlari ichidan qidirish (F.I.O. so'zlari bo'yicha), tyutorlar birinchi. */
async function searchStaff(q: string, onlyTutors: boolean) {
  const words = q.trim().split(/\s+/).filter((w) => w.length >= 2).slice(0, 4);
  if (!words.length && !onlyTutors) return [];
  const conds = words.map((w) => sql`e.full_name ilike ${`%${w.replace(/[%_\\]/g, (m) => `\\${m}`)}%`}`);
  if (onlyTutors) conds.push(sql`exists (select 1 from tutors t where t.employee_id = e.id and t.active)`);
  const r = rowsOf(
    await db.execute(sql`select distinct on (e.full_name, e.id) e.id, e.full_name, e.staff_position_name as pos, d.name->>'uz' as dep,
        exists (select 1 from tutors t where t.employee_id = e.id and t.active) as tutor,
        (select u.id from users u where u.employee_id = e.id or lower(u.name) = lower(e.full_name) order by (u.employee_id = e.id) desc limit 1) as uid
      from employees e left join departments d on d.id = e.department_id
      where e.hemis_active and ${sql.join(conds, sql` and `)} order by e.full_name, e.id limit 60`),
  );
  return r
    .map((x) => ({ id: String(x.id), name: String(x.full_name), position: (x.pos as string | null) ?? null, department: (x.dep as string | null) ?? null, isTutor: x.tutor === true, userId: (x.uid as string | null) ?? null }))
    .sort((a, b) => Number(b.isTutor) - Number(a.isTutor) || a.name.localeCompare(b.name, "uz"));
}

/** Foydalanuvchilar (UX §4.11.5). admin/superadmin — boshqaruv; dekan — o'qish (scope, `users.read` S). */
export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePageUser("users.read", "/settings/users");
  const sp = await searchParams;
  // I-QX07: dev `login-as` hisoblari faqat development'da, alohida ko'rinishda (`?dev=1`); real ro'yxat va hisoblarga kirmaydi.
  const devEnv = process.env.NODE_ENV === "development";
  const showDev = devEnv && sp.dev === "1";
  const [users, faculties] = await Promise.all([loadUsers(session, { dev: showDev }), loadFaculties(session)]);
  const canManage = hasPermission(session, "users.manage");
  const isSuper = session.grants.some((g) => g.role === "superadmin");
  // D-61: admin `admin`/`commission_chair` bera olmaydi.
  const assignable = canManage ? ASSIGNABLE.filter((r) => canAssignRole(session, r) && (isSuper || !D61_SUPER_ONLY.includes(r))) : [];
  const staff = users.ok ? await staffMap(users.data.items.map((u) => u.employeeId).filter((x): x is string => !!x)) : {};
  const staffQ = (sp.staff ?? "").slice(0, 80);
  const onlyTutors = sp.tutors === "1";
  const found = canManage && (staffQ || onlyTutors) ? await searchStaff(staffQ, onlyTutors) : [];
  const sel = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={showDev ? "Dev akkauntlar (faqat development)" : "Foydalanuvchilar va rollar"}
        description={showDev ? "Lokal `login-as` hisoblari — real foydalanuvchilar ro'yxati va ko'rsatkichlariga kirmaydi." : "Kutilayotganlar birinchi. Rol berish, bloklash va identifikatsiyani tasdiqlash audit jurnaliga yoziladi."}
        actions={
          devEnv ? (
            <a href={showDev ? "/settings/users" : "/settings/users?dev=1"} className="text-sm font-medium text-primary hover:underline">
              {showDev ? "Real foydalanuvchilar" : "Dev akkauntlar"}
            </a>
          ) : undefined
        }
      />

      {canManage ? (
        <section className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4" aria-labelledby="staff-h">
          <div>
            <h2 id="staff-h" className="text-sm font-semibold text-fg">HEMIS xodimini topish va huquq berish</h2>
            <p className="text-xs text-muted">ERP&apos;ga hali kirmagan xodim (masalan, tyutor) ham topiladi: &quot;Foydalanuvchi qilish&quot; → o&apos;ng panelda rol bering. Xodim keyin HEMIS orqali kirganda shu akkauntga bog&apos;lanadi.</p>
          </div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-72 flex-1 flex-col gap-1 text-xs text-muted">
              F.I.O.
              <input name="staff" defaultValue={staffQ} placeholder="Masalan: Abduraimov Oybek" className={sel} />
            </label>
            <label className="flex h-9 items-center gap-2 text-sm text-fg">
              <input type="checkbox" name="tutors" value="1" defaultChecked={onlyTutors} /> Faqat tyutorlar
            </label>
            <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm font-medium text-primary-fg hover:bg-primary-hover">Qidirish</button>
          </form>
          {staffQ || onlyTutors ? (
            found.length ? (
              <ul className="divide-y divide-line rounded-control border border-line">
                {found.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
                    <span className="flex min-w-0 flex-col">
                      <span className="flex items-center gap-2 font-medium text-fg">
                        {e.name} {e.isTutor ? <Badge size="sm" tone="success">Tyutor</Badge> : null}
                      </span>
                      <span className="text-xs text-muted">{[e.position, e.department].filter(Boolean).join(" · ") || "—"}</span>
                    </span>
                    {e.userId ? (
                      <a href={`/settings/users?open=${e.userId}&staff=${encodeURIComponent(staffQ)}${onlyTutors ? "&tutors=1" : ""}`} className="text-sm font-medium text-primary hover:underline">
                        Rollarini ko&apos;rish
                      </a>
                    ) : (
                      <form action={addStaffUserAction}>
                        <input type="hidden" name="employeeId" value={e.id} />
                        <input type="hidden" name="staff" value={staffQ} />
                        <button type="submit" className="rounded-control border border-line px-3 py-1.5 text-sm font-medium text-fg hover:bg-hover">Foydalanuvchi qilish</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">HEMIS xodimlari ichida topilmadi.</p>
            )
          ) : null}
        </section>
      ) : null}

      {!users.ok ? (
        <EmptyState variant="error" description={users.message} requestId={users.requestId} retryHref="/settings/users" />
      ) : (
        <UsersView
          users={users.data.items}
          total={users.data.total}
          canManage={canManage}
          viewerIsSuperadmin={isSuper}
          assignableRoles={assignable}
          faculties={faculties.ok ? faculties.data : []}
          staff={staff}
          initialActiveId={sp.open && UUID.test(sp.open) ? sp.open : null}
        />
      )}
    </div>
  );
}
