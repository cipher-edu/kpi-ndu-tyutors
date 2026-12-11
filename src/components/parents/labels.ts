/** D-126: ota-ona aloqa jurnali yorliqlari (server va client uchun umumiy). */
export const PARENT_KIND_OPTIONS = [
  { value: "call", label: "Qo'ng'iroq" },
  { value: "meeting", label: "Uchrashuv" },
  { value: "parents_meeting", label: "Ota-onalar yig'ilishi" },
  { value: "message", label: "Xat-xabar" },
  { value: "online", label: "Onlayn" },
] as const;
export const PARENT_WITH_OPTIONS = [
  { value: "father", label: "Ota" },
  { value: "mother", label: "Ona" },
  { value: "guardian", label: "Vasiy" },
] as const;
export const kindLabel = (k: string) => PARENT_KIND_OPTIONS.find((o) => o.value === k)?.label ?? k;
export const withLabel = (k: string) => PARENT_WITH_OPTIONS.find((o) => o.value === k)?.label ?? k;
