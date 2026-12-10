import "server-only";
import type { KpiPanelContext, KpiResultDto } from "./types";

/**
 * F3 · KPI natijasi yuklash qatlami — YAGONA almashtiriladigan joy (BRIEF "FAQAT REAL MA'LUMOT", D-62, I-D02).
 * Sintetik mock OLIB TASHLANDI. Hozir B1 sxemasida KPI jadvallari (`kpi_models`, `kpi_periods`, `kpi_results`) va B3 servisi
 * (`GET /api/v1/kpi/results/:tutorId?periodId`, ARCHITECTURE §9.2) yo'q → natija yo'q va SABABI qaytariladi; UI to'g'ri bo'sh
 * holatni ko'rsatadi (`KpiAnalysisEmpty`), soxta ball emas. Servis chiqqach faqat shu funksiya ichi almashtiriladi.
 */
export type KpiUnavailableReason = "kpi_not_configured" | "not_computed";

export type KpiLoad =
  | { ok: true; data: { result: KpiResultDto; context: KpiPanelContext } | null; reason?: KpiUnavailableReason; message?: string }
  | { ok: false; status: number; requestId?: string };

export const KPI_REASON_TEXT: Record<KpiUnavailableReason, string> = {
  kpi_not_configured: "KPI modellari va baholash davrlari hali tizimda yaratilmagan — natija hisoblanmagan.",
  not_computed: "Bu davr uchun natija hali hisoblanmagan.",
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- imzo B3 servisi uchun saqlanadi
export async function loadKpiResult(tutorId: string, periodId: string): Promise<KpiLoad> {
  return { ok: true, data: null, reason: "kpi_not_configured", message: KPI_REASON_TEXT.kpi_not_configured };
}
