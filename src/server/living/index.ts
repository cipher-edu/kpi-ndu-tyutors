/** D-125 · Talabaning yashash joyi (ERP) — ommaviy interfeys. */
export {
  getLivingView,
  saveLiving,
  revealLivingSensitive,
  adoptVisitGeo,
  livingFormOptions,
  canEditLiving,
  canAdoptVisitGeo,
  studentsWithoutLivingGeo,
  tutorLivingCounts,
  livingCompletionByFaculty,
  type LivingView,
  type LivingInput,
  type LivingOptions as LivingFormOptions,
  type LivingCompletionRow,
} from "./service";
export { normalizeUzPhone, maskPhone, livingComplete, ADDRESS_MAX } from "./rules";
