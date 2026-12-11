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

/** `prefix` — D-120 xonadon talabalari uchun `hh_<id>_`. */
export function formLivingCheck(form: FormData, prefix = ""): LivingCheckInput | null {
  const mode = String(form.get(`${prefix}living`) ?? "");
  if (mode === "confirmed") return { confirmed: true };
  if (mode !== "changed") return null;
  const roommates = formNum(form.get(`${prefix}livingRoommates`));
  return {
    confirmed: false,
    changes: {
      livingStatus: formStr(form.get(`${prefix}livingStatus`)),
      accommodation: formStr(form.get(`${prefix}livingAccommodation`)),
      roommates: roommates === null ? null : Math.round(roommates),
      note: formStr(form.get(`${prefix}livingNote`)),
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** D-120: xonadondagi qo'shimcha talabalar (`household` takrorlanadi) va har birining yashash tekshiruvi. */
export function formHousehold(form: FormData): { studentId: string; livingCheck: LivingCheckInput | null }[] {
  const ids = [...new Set(form.getAll("household").map(String).filter((x) => UUID.test(x)))];
  return ids.map((id) => ({ studentId: id, livingCheck: formLivingCheck(form, `hh_${id}_`) }));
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
              : k === "household"
                ? i.message.startsWith("Xonadonda") ? i.message : "Xonadondagi talabalar ro'yxatini tekshiring"
              : k === "livingCheck"
                ? i.path.includes("roommates")
                  ? "Xonadoshlar soni 0–50"
                  : i.message
                : i.message;
  }
  return fields;
}
