"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Drawer,
  EmptyState,
  FieldRow,
  FilterChips,
  Input,
  Select,
  Skeleton,
  StatusPill,
  Table,
  formatDate,
  formatDateTime,
  useToast,
  type Column,
} from "@/components/ui";
import { settingsApi, type ApiResult } from "./api.client";
import { ROLE_LABEL, ROLES_REQUIRING_BASIS } from "./labels";
import type { FacultyOption, RoleCode, UserDetailDto, UserDto, UserRoleDto } from "./types";

/*
 * Foydalanuvchilar va rollar (UX §4.11.5) — B3 API (docs/API.md §5). Client: filtr/qidiruv/drawer; ro'yxat serverdan prop.
 * RBAC (§5.2, D-61): admin superadmin qatorlariga tegmaydi, `admin`/`commission_chair` bera olmaydi — `assignableRoles` serverda.
 * Drawer ochilganda `GET /users/:id` (identities) client'da yuklanadi.
 */

export type UsersViewProps = {
  users: UserDto[];
  total: number;
  canManage: boolean;
  viewerIsSuperadmin: boolean;
  assignableRoles: RoleCode[];
  faculties: FacultyOption[];
  /** Dev vitrina: drawer tafsilotini API'dan yuklamaslik. */
  offline?: boolean;
  /** employeeId → HEMIS ma'lumoti (lavozim, bo'lim, tyutormi) */
  staff?: Record<string, { position: string | null; department: string | null; isTutor: boolean }>;
  /** Sahifa ochilganda drawer'da ochiladigan foydalanuvchi (yangi qo'shilgan) */
  initialActiveId?: string | null;
};

const STATUS_ORDER: Record<string, number> = { pending: 0, active: 1, blocked: 2 };
const PROVIDER_LABEL: Record<string, string> = { hemis_employee: "HEMIS xodim (OAuth)", hemis_tutor: "Tyutor API", local: "Login/parol" };

function scopeText(r: UserRoleDto, faculties: FacultyOption[]): string {
  if (r.scopeKind === "global") return "Global";
  if (r.scopeKind === "self") return "O'ziniki";
  return faculties.find((f) => f.id === r.facultyId)?.label ?? "Fakultet";
}

const roleName = (r: UserRoleDto) => r.label || ROLE_LABEL[r.role as RoleCode] || r.role;

function RoleChips({ roles, faculties }: { roles: UserRoleDto[]; faculties: FacultyOption[] }) {
  if (!roles.length) return <span className="text-xs text-subtle">rol yo&apos;q</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {roles.map((r) => {
        // I-QX11: uzun fakultet nomi karta chetidan kesilmasin — chip kengligi cheklangan, to'liq matn tooltip'da.
        const text = `${roleName(r)}${r.scopeKind === "faculty" ? ` · ${scopeText(r, faculties)}` : ""}`;
        return (
          // `Badge` ichida `max-w-full` bor (cn — oddiy join) — kenglik cheklovi o'rovchi span'da
          <span key={r.id} className="flex min-w-0 max-w-[10rem]">
            <Badge size="sm" tone={r.role === "superadmin" || r.role === "admin" ? "primary" : "neutral"} title={text}>
              {text}
            </Badge>
          </span>
        );
      })}
    </span>
  );
}

export function UsersView({ users, total, canManage, viewerIsSuperadmin, assignableRoles, faculties, offline, staff = {}, initialActiveId = null }: UsersViewProps) {
  const [status, setStatus] = useState<string[]>([]);
  const [roleF, setRoleF] = useState<string[]>([]);
  const [kind, setKind] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [activeId, setActiveId] = useState<string | null>(initialActiveId);
  const isTutor = useCallback((u: UserDto) => !!(u.employeeId && staff[u.employeeId]?.isTutor), [staff]);
  const activeRoles = (u: UserDto) => u.roles.filter((r) => !r.validTo);
  const roleCounts = useMemo(() => {
    const c: Record<string, number> = { none: 0 };
    users.forEach((u) => {
      const rs = activeRoles(u);
      if (!rs.length) c.none++;
      new Set(rs.map((r) => r.role)).forEach((r) => (c[r] = (c[r] ?? 0) + 1));
    });
    return c;
  }, [users]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { pending: 0, active: 0, blocked: 0 };
    users.forEach((u) => (c[u.status] = (c[u.status] ?? 0) + 1));
    return c;
  }, [users]);

  const rows = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase("uz");
    return users
      .filter((u) => (status.length ? status.includes(u.status) : true))
      .filter((u) => (roleF.length ? roleF.some((r) => (r === "none" ? activeRoles(u).length === 0 : activeRoles(u).some((x) => x.role === r))) : true))
      .filter((u) => (kind.length ? kind.some((k) => (k === "tutor" ? isTutor(u) : k === "staff" ? !!u.employeeId && !isTutor(u) : !u.employeeId)) : true))
      .filter((u) => {
        if (!needle) return true;
        const st = u.employeeId ? staff[u.employeeId] : undefined;
        return `${u.name} ${u.login} ${st?.department ?? ""} ${st?.position ?? ""}`.toLocaleLowerCase("uz").includes(needle);
      })
      .sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || a.name.localeCompare(b.name, "uz"));
  }, [users, status, roleF, kind, q, staff, isTutor]);

  const active = users.find((u) => u.id === activeId) ?? null;
  const isSuperRow = !!active?.roles.some((r) => r.role === "superadmin");

  const columns: Column<UserDto>[] = [
    {
      id: "name",
      header: "F.I.O",
      sticky: "start",
      minWidth: 220,
      cell: (u) => (
        <span className="flex items-center gap-2.5">
          <Avatar name={u.name} src={u.pictureUrl ?? undefined} size="sm" />
          <span className="min-w-0 max-w-[18rem]">
            <span className="block truncate font-medium text-fg" title={u.name}>{u.name}</span>
            <span className="block truncate text-xs text-muted">{u.login.startsWith("dev:") ? "dev login-as (lokal)" : u.login}</span>
          </span>
        </span>
      ),
    },
    {
      id: "hemis",
      header: "HEMIS lavozimi / bo'lim",
      minWidth: 220,
      cell: (u) => {
        const st = u.employeeId ? staff[u.employeeId] : undefined;
        if (!st) return <span className="text-xs text-subtle">HEMIS xodimi emas</span>;
        return (
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-1.5 truncate">
              {st.position ?? "—"}
              {st.isTutor ? <Badge size="sm" tone="success">Tyutor</Badge> : null}
            </span>
            <span className="truncate text-xs text-muted" title={st.department ?? undefined}>{st.department ?? ""}</span>
          </span>
        );
      },
    },
    { id: "roles", header: "Rollar", minWidth: 180, cell: (u) => <RoleChips roles={u.roles} faculties={faculties} /> },
    { id: "status", header: "Holat", cell: (u) => <StatusPill domain="user" status={u.status} size="sm" /> },
    { id: "last", header: "Oxirgi kirish", align: "end", cell: (u) => <span className="te-num">{formatDateTime(u.lastLoginAt)}</span> },
  ];

  return (
    <div className="flex flex-col gap-4">
      {counts.pending > 0 ? (
        <Alert tone="warning" title={`${counts.pending} ta foydalanuvchi tasdiq kutmoqda`}>
          Rol berilmaguncha ular faqat &quot;Kutish&quot; sahifasini ko&apos;radi.
        </Alert>
      ) : null}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <FilterChips
          label="Holat bo'yicha filtr"
          allLabel="Hammasi"
          value={status}
          onChange={setStatus}
          options={[
            { value: "pending", label: "Kutilmoqda", count: counts.pending, tone: "warning" },
            { value: "active", label: "Faol", count: counts.active },
            { value: "blocked", label: "Bloklangan", count: counts.blocked },
          ]}
        />
        <Input
          type="search"
          size="sm"
          iconLeft="search"
          placeholder="F.I.O, login yoki bo'lim"
          aria-label="Foydalanuvchilarni qidirish"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="md:w-72"
        />
      </div>
      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
        <FilterChips
          label="Rol bo'yicha filtr"
          allLabel="Barcha rollar"
          value={roleF}
          onChange={setRoleF}
          options={[
            ...Object.keys(roleCounts)
              .filter((r) => r !== "none")
              .sort((a, b) => (roleCounts[b] ?? 0) - (roleCounts[a] ?? 0))
              .map((r) => ({ value: r, label: ROLE_LABEL[r as RoleCode] ?? r, count: roleCounts[r] })),
            { value: "none", label: "Rolsiz", count: roleCounts.none, tone: "warning" as const },
          ]}
        />
        <FilterChips
          label="Xodim turi"
          allLabel="Hammasi"
          value={kind}
          onChange={setKind}
          options={[
            { value: "tutor", label: "HEMIS tyutori", count: users.filter(isTutor).length },
            { value: "staff", label: "Boshqa xodim", count: users.filter((u) => !!u.employeeId && !isTutor(u)).length },
            { value: "external", label: "HEMIS'dan tashqari", count: users.filter((u) => !u.employeeId).length },
          ]}
        />
        <span className="text-xs text-muted md:ml-auto">
          Ko&apos;rsatilmoqda: {rows.length} / {users.length}
        </span>
      </div>
      <Table
        caption="Foydalanuvchilar"
        columns={columns}
        rows={rows}
        getRowId={(u) => u.id}
        onRowClick={(u) => setActiveId(u.id)}
        activeRowId={activeId ?? undefined}
        rowTone={(u) => (u.status === "pending" ? "warning" : undefined)}
        empty={
          q || status.length ? undefined : (
            <EmptyState
              compact
              icon="users"
              title="Foydalanuvchi yo'q"
              description={
                viewerIsSuperadmin
                  ? "ERP'da hali foydalanuvchi yo'q: xodim HEMIS orqali kirgach yoki yuqoridagi qidiruv orqali rol berilgach shu yerda ko'rinadi."
                  : "Sizning doirangizda (fakultet) ERP foydalanuvchisi hali yo'q: xodim HEMIS orqali kirgach yoki administrator rol bergach shu yerda ko'rinadi."
              }
            />
          )
        }
        footer={total > users.length ? <span className="text-xs text-muted">Birinchi {users.length} ta ko&apos;rsatildi (jami {total}).</span> : undefined}
      />
      <UserDrawer
        key={active?.id ?? "none"}
        user={active}
        onClose={() => setActiveId(null)}
        canEdit={canManage && (viewerIsSuperadmin || !isSuperRow)}
        assignableRoles={assignableRoles}
        faculties={faculties}
        offline={offline}
      />
    </div>
  );
}

type DetailState = { loading: boolean; data: UserDetailDto | null; error: string | null };

function useUserDetail(id: string | null, offline?: boolean): DetailState {
  const [state, setState] = useState<DetailState>({ loading: !!id && !offline, data: null, error: null });
  useEffect(() => {
    if (!id || offline) return;
    let alive = true;
    void settingsApi.getUser(id).then((r) => {
      if (alive) setState(r.ok ? { loading: false, data: r.data, error: null } : { loading: false, data: null, error: r.message });
    });
    return () => {
      alive = false;
    };
  }, [id, offline]);
  return state;
}

function UserDrawer({
  user,
  onClose,
  canEdit,
  assignableRoles,
  faculties,
  offline,
}: {
  user: UserDto | null;
  onClose: () => void;
  canEdit: boolean;
  assignableRoles: RoleCode[];
  faculties: FacultyOption[];
  offline?: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRole, setConfirmRole] = useState<string | null>(null);
  const detail = useUserDetail(user?.id ?? null, offline);

  async function act<T>(id: string, run: () => Promise<ApiResult<T>>, okText: string): Promise<boolean> {
    setBusy(id);
    const res = await run();
    setBusy(null);
    if (!res.ok) {
      toast.toast({
        tone: "danger",
        title: res.status === 409 ? "Ma'lumot o'zgargan yoki takror — sahifani yangilang" : "Saqlanmadi",
        description: res.requestId ? `${res.message} (ID: ${res.requestId})` : res.message,
      });
      return false;
    }
    toast.success(okText);
    router.refresh();
    return true;
  }

  return (
    <Drawer
      open={user !== null}
      onClose={onClose}
      size="md"
      title={user?.name ?? ""}
      description={user ? `${user.login.startsWith("dev:") ? "dev login-as (lokal)" : user.login}${user.lastLoginAt ? ` · oxirgi kirish ${formatDateTime(user.lastLoginAt)}` : ""}` : undefined}
      headerExtra={user ? <StatusPill domain="user" status={user.status} /> : null}
    >
      {user ? (
        <div className="flex flex-col gap-6">
          {!canEdit ? (
            <Alert tone="info" icon="lock">
              Faqat o&apos;qish.
            </Alert>
          ) : null}

          <section aria-labelledby="ud-roles" className="flex flex-col gap-2">
            <h3 id="ud-roles" className="m-0 text-sm font-semibold text-fg">Amaldagi rollar</h3>
            {user.roles.length ? (
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {user.roles.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line-subtle p-3 text-sm">
                    <span className="font-medium text-fg">{roleName(r)}</span>
                    <span className="text-xs text-muted">
                      {scopeText(r, faculties)}
                      {r.basisDoc ? ` · ${r.basisDoc}` : ""} · {formatDate(r.validFrom)} dan
                    </span>
                    {canEdit && r.role !== "superadmin" ? (
                      confirmRole === r.id ? (
                        <span className="ml-auto flex gap-2">
                          <Button size="xs" onClick={() => setConfirmRole(null)}>
                            Bekor
                          </Button>
                          <Button
                            size="xs"
                            variant="danger"
                            loading={busy === `rm-${r.id}`}
                            onClick={async () => {
                              if (await act(`rm-${r.id}`, () => settingsApi.removeRole(user.id, r.id), "Rol olib tashlandi")) setConfirmRole(null);
                            }}
                          >
                            Tasdiqlash
                          </Button>
                        </span>
                      ) : (
                        <Button size="xs" variant="danger-ghost" className="ml-auto" onClick={() => setConfirmRole(r.id)} aria-label={`${roleName(r)} rolini olib tashlash`}>
                          Olib tashlash
                        </Button>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-muted">Rol berilmagan.</p>
            )}
            {canEdit ? <p className="m-0 text-xs text-subtle">Rol o&apos;zgarsa foydalanuvchining barcha sessiyalari tugatiladi; tarix saqlanadi.</p> : null}
          </section>

          {canEdit && assignableRoles.length ? (
            <AddRoleForm
              roles={assignableRoles}
              faculties={faculties}
              busy={busy === "add"}
              onSubmit={(body) => act("add", () => settingsApi.assignRole(user.id, body), "Rol berildi")}
            />
          ) : null}

          <section aria-labelledby="ud-id" aria-busy={detail.loading || undefined} className="flex flex-col gap-2">
            <h3 id="ud-id" className="m-0 text-sm font-semibold text-fg">Identifikatsiyalar</h3>
            {offline ? (
              <p className="m-0 text-sm text-muted">Dev vitrina: tafsilot API&apos;dan yuklanmaydi.</p>
            ) : detail.loading ? (
              <Skeleton height={36} />
            ) : detail.error ? (
              <EmptyState compact variant="error" description={detail.error} />
            ) : detail.data?.identities.length ? (
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
                {detail.data.identities.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-3">
                    <span className="font-medium">{PROVIDER_LABEL[i.provider] ?? i.provider}</span>
                    <span className="text-xs text-muted">
                      {formatDate(i.createdAt)} dan{i.lastSeenAt ? ` · oxirgi ${formatDateTime(i.lastSeenAt)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-muted">Bog&apos;langan HEMIS identifikatsiyasi yo&apos;q.</p>
            )}
          </section>

          {canEdit ? (
            <section aria-labelledby="ud-st" className="flex flex-col gap-2 border-t border-line pt-4">
              <h3 id="ud-st" className="m-0 text-sm font-semibold text-fg">Holat</h3>
              <p className="m-0 text-xs text-muted">Bloklanganda foydalanuvchining barcha sessiyalari avtomatik tugatiladi.</p>
              <div>
                {user.status !== "active" ? (
                  <Button variant="primary" size="sm" loading={busy === "st"} onClick={() => act("st", () => settingsApi.setUserStatus(user.id, "active", user.updatedAt), "Faollashtirildi")}>
                    Faollashtirish
                  </Button>
                ) : (
                  <Button variant="danger" size="sm" loading={busy === "st"} onClick={() => act("st", () => settingsApi.setUserStatus(user.id, "blocked", user.updatedAt), "Bloklandi")}>
                    Bloklash
                  </Button>
                )}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </Drawer>
  );
}

function AddRoleForm({
  roles,
  faculties,
  busy,
  onSubmit,
}: {
  roles: RoleCode[];
  faculties: FacultyOption[];
  busy: boolean;
  onSubmit: (b: { role: RoleCode; scopeKind: "global" | "faculty" | "self"; facultyId: string | null; basisDoc: string | null }) => Promise<boolean>;
}) {
  const [role, setRole] = useState<RoleCode | "">("");
  const [scope, setScope] = useState<"global" | "faculty">("global");
  const [facultyId, setFacultyId] = useState("");
  const [docNo, setDocNo] = useState("");
  const [docDate, setDocDate] = useState("");
  const [tried, setTried] = useState(false);

  const needsBasis = role !== "" && ROLES_REQUIRING_BASIS.includes(role);
  // ROLE_SCOPES (§5.1): dekan — faqat fakultet; komissiya/inspektor — global yoki fakultet; tyutor — self; qolganlar — global.
  const scopeChoice = role === "commission" || role === "prevention_inspector";
  const scopeKind: "global" | "faculty" | "self" = role === "dean" ? "faculty" : role === "tutor" ? "self" : scopeChoice ? scope : "global";
  const errors = {
    role: role === "" ? "Rolni tanlang" : null,
    faculty: scopeKind === "faculty" && !facultyId ? "Fakultetni tanlang" : null,
    docNo: needsBasis && !docNo.trim() ? "Buyruq raqami majburiy" : null,
    docDate: needsBasis && !docDate ? "Buyruq sanasi majburiy" : null,
  };
  const invalid = Object.values(errors).some(Boolean);
  const err = (k: keyof typeof errors) => (tried ? (errors[k] ?? undefined) : undefined);

  return (
    <form
      noValidate
      aria-labelledby="ud-add"
      className="flex flex-col gap-3 rounded-card border border-line p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setTried(true);
        if (invalid || role === "") return;
        const ok = await onSubmit({
          role,
          scopeKind,
          facultyId: scopeKind === "faculty" ? facultyId : null,
          basisDoc: needsBasis ? `Buyruq № ${docNo.trim()}, ${formatDate(docDate)}` : null,
        });
        if (ok) {
          setRole("");
          setDocNo("");
          setDocDate("");
          setTried(false);
        }
      }}
    >
      <h3 id="ud-add" className="m-0 text-sm font-semibold text-fg">Rol qo&apos;shish</h3>
      <FieldRow id="ar-role" label="Rol" required error={err("role")}>
        {(p) => <Select {...p} value={role} onChange={(v) => setRole(v as RoleCode | "")} placeholder="Tanlang…" options={roles.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} invalid={!!err("role")} />}
      </FieldRow>
      {scopeChoice || role === "dean" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {scopeChoice ? (
            <FieldRow id="ar-scope" label="Doira">
              {(p) => <Select {...p} value={scope} onChange={(v) => setScope(v === "faculty" ? "faculty" : "global")} options={[{ value: "global", label: "Global" }, { value: "faculty", label: "Fakultet" }]} />}
            </FieldRow>
          ) : null}
          {scopeKind === "faculty" ? (
            <FieldRow id="ar-fac" label="Fakultet" required error={err("faculty")}>
              {(p) => <Select {...p} value={facultyId} onChange={setFacultyId} placeholder="Tanlang…" options={faculties.map((f) => ({ value: f.id, label: f.label }))} invalid={!!err("faculty")} />}
            </FieldRow>
          ) : null}
        </div>
      ) : null}
      {needsBasis ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldRow id="ar-docno" label="Buyruq №" required error={err("docNo")} hint="Asos hujjati — komissiya uchun majburiy">
            {(p) => <Input {...p} value={docNo} onChange={(e) => setDocNo(e.target.value)} invalid={!!err("docNo")} maxLength={50} />}
          </FieldRow>
          <FieldRow id="ar-docdate" label="Buyruq sanasi" required error={err("docDate")}>
            {(p) => <Input {...p} type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} invalid={!!err("docDate")} />}
          </FieldRow>
        </div>
      ) : null}
      <div>
        <Button type="submit" variant="primary" size="sm" iconLeft="plus" loading={busy}>
          Rol berish
        </Button>
      </div>
    </form>
  );
}
