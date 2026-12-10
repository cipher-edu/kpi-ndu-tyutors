/**
 * K2 · KPI boshqaruv servislari (yozish + admin o'qish). Shartnoma — docs/board/K2.md.
 * Dvigatel uchun o'qish (davr, model, siyosat) — K1 `src/server/kpi/model.ts`.
 */
export * from "./models";
export * from "./weights";
export * from "./periods";
export * from "./surveys";
export * from "./incentives";
export * from "./contest";
export { A_TEMPLATES, isATemplateCode, type ATemplate, type ATemplateCode } from "./templates";
export { type Actor } from "./common";
