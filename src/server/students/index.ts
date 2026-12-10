/** B3 · Talabalar domeni ommaviy interfeysi. */
export {
  listStudents,
  getStudent,
  getStudentContact,
  putStudentProfileExt,
  activeStudentIdsOfTutor,
  ProfileExtInput,
  STUDENT_LIST_OPTIONS,
  type StudentListItem,
} from "./service";
export { studentScopeWhere } from "./scope";
export { getStudentPassport, type StudentPassportDto } from "./passport";
