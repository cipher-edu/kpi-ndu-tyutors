/**
 * `GET /api/v1/students/:id` — talaba pasporti (kontaktlarsiz): `getStudent` + klassifikator nomlari, akademik/davomat/kontrakt
 * (sinxronlanmagan bo'lsa `{value:null, reason}`). Scope tashqarisi (boshqa fakultet) → 404.
 */
import { apiRoute, ok } from "@/server/http";
import { getStudentPassport } from "@/server/students";

export const dynamic = "force-dynamic";

export const GET = apiRoute<{ id: string }>(async ({ params, actor }) => ok(await getStudentPassport(actor, params.id)));
