/** D-125 · Erta ogohlantirish (xavf balli) — ommaviy interfeys. */
export { RISK_FACTORS, RISK_FACTOR_LABEL, RISK_MODEL_DEFAULTS, RiskModelSchema, computeRisk, resolveRiskModel, zoneOfScore, type RiskModel, type RiskLevel, type RiskFactorKey } from "./model";
export {
  canManageRisk,
  getRiskModel,
  saveRiskModel,
  runRiskScoring,
  recomputeRiskNow,
  lastRiskRun,
  studentRisk,
  tutorRiskyStudents,
  riskDistribution,
  type RiskRunInfo,
  type StudentRiskView,
  type RiskyStudent,
} from "./service";
