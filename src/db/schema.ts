/**
 * B1 egaligi: barcha jadvallar `src/db/schema/*` da, shu yerdan qayta eksport qilinadi (drizzle.config.ts → shu fayl).
 * Yangi sxema fayli qo'shilsa — B1 shu ro'yxatga qo'shadi (B2: `auth.ts`).
 */
export * from "./schema/org";
export * from "./schema/people";
export * from "./schema/students";
export * from "./schema/academic"; // B1: HEMIS akademik/holat/davomat/kontrakt (SOURCE-MAP E7–E13)
export * from "./schema/visits";
export * from "./schema/hemis";
export * from "./schema/monitoring";
export * from "./schema/settings";
export * from "./schema/jobs";
export * from "./schema/auth"; // B2 (users, sessions, rollar, sirlar, audit, rate-limit, HEMIS limitator + so'rov jurnali)
export * from "./schema/kpi"; // K1: KPI modellar/davrlar (K2 boshqaradi) — ARCH §6 #29–#39
export * from "./schema/kpi-evidence"; // K1: dalil, tasdiqlash, flaglar — §6 #40–#45
export * from "./schema/rating"; // K1: kpi_results, kpi_scores, kpi_result_diffs — §6 #47–#49
export * from "./schema/surveys"; // K2: anonim so'rovnomalar — §6 #54–#58
export * from "./schema/kpi-incentives"; // K2: rag'bat/ustama va tanlov — §6 #51–#53
export * from "./schema/notify"; // D-121: Telegram, ilova bildirishnomalari, outbox, monitoring ogohlantirishlari
export * from "./schema/living"; // D-125: ERP yashash joyi (tyutor to'ldiradi), tarix, xavf modeli davomat snapshotlari
export * from "./schema/parents"; // D-126: ota-ona bilan aloqa jurnali
