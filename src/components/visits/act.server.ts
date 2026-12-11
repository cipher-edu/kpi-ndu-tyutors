import "server-only";
import { headers } from "next/headers";
import { getRequestInfo, type RbacContext } from "@/server/auth";
import { AppError } from "@/server/http/errors";
import { getOfficialSettings } from "@/server/reports/official-settings";
import { appOrigin } from "@/server/security/ip";
import { getActView, type ActView } from "@/server/visits";

/*
 * D-127: akt hujjati ma'lumoti — modal "Akt" tabi, `/visits/[id]?tab=act` va chop etish sahifasi uchun umumiy yuklovchi.
 * Faqat shu tab/sahifa ochilganda chaqiriladi (audit `visit.act_doc.view` va geokoder keshi shu yerda).
 */

export type ActDocData = {
  view: ActView;
  verifyUrl: string | null;
  university: string;
  printHref: string;
};

/** Ko'rinmaydigan/yo'q tashrif → null. */
export async function loadActDocument(ctx: RbacContext, visitId: string): Promise<ActDocData | null> {
  let view: ActView;
  try {
    view = await getActView(ctx, visitId, await getRequestInfo());
  } catch (e) {
    if (e instanceof AppError) return null;
    throw e;
  }
  const [official, h] = await Promise.all([getOfficialSettings(), headers()]);
  const host = h.get("host");
  const origin = appOrigin(host ? `http://${host}` : undefined) ?? "";
  return {
    view,
    verifyUrl: view.act ? `${origin}/verify/act/${view.act.code}` : null,
    university: official.university,
    printHref: `/visits/${view.visit.id}/act`,
  };
}
