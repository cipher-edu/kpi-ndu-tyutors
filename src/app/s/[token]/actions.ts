"use server";
/** Ommaviy anonim so'rovnoma: ovoz berish. Login yo'q; qurilma kaliti — httpOnly cookie (30 kun), DB'da faqat HMAC. */
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { resolvePublicSurvey, submitPublicSurvey } from "@/server/kpi/manage/survey-public";
import { ipFromHeaders } from "@/server/security/ip";

const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;

export async function voteAction(f: FormData) {
  const token = String(f.get("token") ?? "");
  if (!TOKEN_RE.test(token)) redirect("/s/invalid?r=inactive");
  const s = await resolvePublicSurvey(token);
  if (!s.ok) redirect(`/s/${token}?r=${s.reason}`);
  const jar = await cookies();
  const name = `te_svote_${s.surveyId.replace(/-/g, "")}`;
  let device = jar.get(name)?.value;
  if (!device || !/^[A-Za-z0-9_-]{22,64}$/.test(device)) {
    device = randomBytes(24).toString("base64url");
    jar.set(name, device, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/s", maxAge: 30 * 86_400 });
  }
  const answers: Record<string, unknown> = {};
  for (const q of s.questions) answers[q.code] = f.get(`q_${q.code}`);
  const ip = ipFromHeaders(await headers());
  const r = await submitPublicSurvey(token, device, answers, ip);
  redirect(`/s/${token}?r=${r.ok ? "done" : r.reason}`);
}
