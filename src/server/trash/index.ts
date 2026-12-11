/** D-128 · Savat: ro'yxat, tiklash, butunlay o'chirish, avtomatik tozalash sozlamasi. Qoidalar — `rules.ts` (sof). */
export {
  listTrash,
  countTrash,
  restoreTrashItem,
  purgeTrashItem,
  purgeExpired,
  getTrashSettings,
  saveTrashSettings,
  parseTrashFilter,
  describeTrashRow,
  TrashFilter,
  TrashSettingsInput,
  type TrashItemDto,
  type TrashList,
} from "./service";
export * from "./rules";
