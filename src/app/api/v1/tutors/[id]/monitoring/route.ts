/** `GET /api/v1/tutors/:id/monitoring?days=30` — snapshot vaqt qatorlari (HEMIS chaqirilmaydi). */
import { apiRoute, ok, ValidationError } from "@/server/http";
import { getTutorMonitoring } from "@/server/monitoring";

export const dynamic = "force-dynamic";

export const GET = apiRoute<{ id: string }>(async ({ url, params, actor }) => {
  const raw = url.searchParams.get("days") ?? "30";
  if (!/^\d{1,3}$/.test(raw)) throw new ValidationError("So'rov parametri noto'g'ri", { days: "1..366" });
  return ok(await getTutorMonitoring(actor, params.id, Number(raw)));
});
