/**
 * F3 · "Tyutor KPI tahlili" paneli tiplari. Natija shakli — B3 dvigatelining API ko'rinishi (`KpiResultDto`, D-40: ball, 2 xona).
 * Faqat `import type` — dvigatel kodi bundle'ga tushmaydi.
 */
import type {
  BlockResultDto,
  CriterionResultDto,
  KpiResultDto,
  ModifierResultDto,
  ThresholdResult,
} from "@/server/kpi/engine/types";

export type { BlockResultDto, CriterionResultDto, KpiResultDto, ModifierResultDto, ThresholdResult };

/** Toifa shkalasi bandi (model versiyasining `scales` i, ball). `min` — pastki chegara `≥` (§7.7). */
export type KpiScaleBand = { code: string; label: string; min: number };

/** Mezon bo'yicha qaror (tasdiqlagan kim, qachon) — `kpi_scores` dan; panel manba nishoni uchun. */
export type CriterionDecision = { by: string; at: string };

export type KpiFlagView = {
  id: string;
  kind: "falseData" | "seriousOffense" | "studentWinners" | "overNorm";
  status: "proposed" | "confirmed" | "revoked";
  note: string;
};

/**
 * Panel konteksti — `KpiResult` da yo'q, lekin `GET /kpi/results/:tutorId` javobi yonida keladi
 * (B3 bilan kelishiladi: `docs/API.md`). Mock yo'q — B3 servisi chiqquncha `api.server.ts` bo'sh holat qaytaradi.
 */
export type KpiPanelContext = {
  tutor: {
    id: string;
    fullName: string;
    faculty: string;
    position: string;
    tenureYears: number | null;
    studentCount: number;
    /** Yuklama koeffitsienti (1 — qo'llanmagan). */
    loadCoef: number;
    ratingPlace: number | null;
  };
  period: { id: string; label: string };
  model: { code: string; label: string; versionNo: number };
  resultStatus: "provisional" | "final";
  scales: KpiScaleBand[];
  decisions: Record<string, CriterionDecision | undefined>;
  flags: KpiFlagView[];
};

/** Panelga kim qarayapti — tugmalar va maxfiylik (UX §5.4 "Tyutor uchun farq"). */
export type KpiViewer = "staff" | "tutor";
