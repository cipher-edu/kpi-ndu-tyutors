import type { Metadata } from "next";
import { Alert, Button } from "@/components/ui";
import { PublicFrame } from "@/components/shell/PublicFrame";
import { resolvePublicSurvey } from "@/server/kpi/manage/survey-public";
import { voteAction } from "./actions";

export const metadata: Metadata = { title: "Anonim so'rovnoma", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

const MSG: Record<string, { tone: "success" | "warning" | "danger" | "info"; text: string }> = {
  done: { tone: "success", text: "Rahmat! Javobingiz anonim tarzda qabul qilindi." },
  already: { tone: "info", text: "Bu qurilmadan allaqachon javob berilgan. Rahmat!" },
  inactive: { tone: "warning", text: "Havola faol emas yoki javoblar soni to'lgan." },
  closed: { tone: "warning", text: "So'rovnoma yopilgan." },
  not_configured: { tone: "danger", text: "So'rovnoma hozircha mavjud emas." },
  invalid: { tone: "danger", text: "Barcha savollarga 1 dan 5 gacha baho bering." },
  rate: { tone: "warning", text: "So'rovlar juda ko'p. Birozdan keyin qayta urinib ko'ring." },
};
const SCALE = [1, 2, 3, 4, 5];

/** `/s/[token]` — talaba uchun anonim so'rovnoma (login yo'q). Ism, ID, IP saqlanmaydi (D-105). */
export default async function PublicSurveyPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await params;
  const sp = await searchParams;
  const r = typeof sp.r === "string" && MSG[sp.r] ? sp.r : null;
  const s = await resolvePublicSurvey(token);
  const final = r === "done" || r === "already";
  return (
    <PublicFrame>
      <h1 className="mt-6 text-xl font-semibold text-fg">{s.ok ? s.title : "Anonim so'rovnoma"}</h1>
      {s.ok ? <p className="mt-1 text-sm text-muted">Guruh: {s.groupName}. Javoblar anonim: ism, ID yoki IP saqlanmaydi; tyutor kim baho berganini ko&apos;rmaydi.</p> : null}
      {r ? (
        <Alert tone={MSG[r].tone} role="status" className="mt-4">{MSG[r].text}</Alert>
      ) : !s.ok ? (
        <Alert tone={MSG[s.reason].tone} role="status" className="mt-4">{MSG[s.reason].text}</Alert>
      ) : null}
      {s.ok && !final ? (
        <form action={voteAction} className="mt-5 flex flex-col gap-4">
          <input type="hidden" name="token" value={token} />
          <p className="text-xs text-subtle">1 — juda yomon, 5 — a&apos;lo</p>
          {s.questions.map((q, i) => (
            <fieldset key={q.code} className="rounded-md border border-line p-3">
              <legend className="px-1 text-sm font-medium text-fg">{i + 1}. {q.text}</legend>
              <div className="mt-2 flex justify-between gap-1">
                {SCALE.map((v) => (
                  <label key={v} className="flex flex-1 cursor-pointer flex-col items-center gap-1 rounded-md border border-line-subtle py-2 text-sm text-fg has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
                    <input type="radio" name={`q_${q.code}`} value={v} required className="accent-[var(--te-primary)]" />
                    {v}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <Button type="submit" variant="primary" fullWidth>Yuborish</Button>
        </form>
      ) : null}
    </PublicFrame>
  );
}
