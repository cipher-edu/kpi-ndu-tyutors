import "server-only";
import type { LivingCheckInput } from "@/server/visits";

/*
 * Tashrif formasi (yaratish/tahrir) FormData → servis kiritmasi. Vaqt — Toshkent (UTC+5, yozgi vaqt yo'q).
 * Yashash tekshiruvi: `living=confirmed|changed|""` (tekshirilmadi → null).
 */

const LOCAL_DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export const formNum = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
export const formStr = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return s ? s : null;
};

export function formVisitedAt(form: FormData): string {
  const local = String(form.get("visitedAt") ?? "");
  return LOCAL_DT.test(local) ? `${local}:00+05:00` : local;
}

export function formLivingCheck(form: FormData): LivingCheckInput | null {
  const mode = String(form.get("living") ?? "");
  if (mode === "confirmed") return { confirmed: true };
  if (mode !== "changed") return null;
  const roommates = formNum(form.get("livingRoommates"));
  return {
    confirmed: false,
    changes: {
      livingStatus: formStr(form.get("livingStatus")),
      accommodation: formStr(form.get("livingAccommodation")),
      roommates: roommates === null ? null : Math.round(roommates),
      note: formStr(form.get("livingNote")),
    },
  };
}

/** Zod xatolari → maydon matnlari (forma tilida). */
export function fieldErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const i of issues) {
    const k = String(i.path[0] ?? "form");
    fields[k] ??=
      k === "studentId"
        ? "Talabani tanlang"
        : k === "visitedAt"
          ? "Sana va vaqtni kiriting"
          : k === "kind"
            ? "Tashrif turini tanlang"
            : k === "geo"
              ? "Joylashuv noto'g'ri"
              : k === "livingCheck"
                ? i.path.includes("roommates")
                  ? "Xonadoshlar soni 0–50"
                  : i.message
                : i.message;
  }
  return fields;
}
