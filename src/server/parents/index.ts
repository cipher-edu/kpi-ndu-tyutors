/** D-126 · Ota-ona bilan aloqa jurnali. */
export {
  listStudentContacts,
  listTutorContacts,
  createContact,
  updateContact,
  deleteContact,
  revealContactPhone,
  contactsCountByTutor,
  ContactInput,
  ContactPatch,
  KIND_LABEL as PARENT_KIND_LABEL,
  WITH_LABEL as PARENT_WITH_LABEL,
  CONTACT_TEXT_MAX,
  type ParentContactDto,
} from "./service";
export { canCreateContact, canEditContact, canReadContacts, canViewContactPhone, maskPhone, CONTACT_EDIT_WINDOW_MS } from "./access";
