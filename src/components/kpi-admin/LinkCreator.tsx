"use client";
/** Guruh havolalarini yaratish: tokenli URL'lar faqat shu javobda bir marta ko'rsatiladi (DB'da HMAC). */
import { useActionState, useState } from "react";
import { Alert, Button, csvFilename, downloadCsv, toCsv } from "@/components/ui";
import type { LinksState } from "@/app/(app)/kpi/surveys/actions";

type Props = {
  surveyId: string;
  groups: { id: string; name: string; faculty: string | null; tutorName: string; size: number }[];
  action: (prev: LinksState, f: FormData) => Promise<LinksState>;
  loopback: boolean;
};

export function LinkCreator({ surveyId, groups, action, loopback }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (url: string) => {
    await navigator.clipboard.writeText(url).catch(() => undefined);
    setCopied(url);
  };
  return (
    <div className="flex flex-col gap-3">
      <form action={formAction} className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <input type="hidden" name="surveyId" value={surveyId} />
        <label className="flex flex-col gap-1 text-xs text-muted">
          <span className="font-medium text-fg">Guruh (bitta faol tyutori bor)</span>
          <select name="groupId" className="h-9 rounded-md border border-line bg-surface px-2.5 text-sm text-fg" defaultValue="">
            <option value="">— tanlang —</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {g.tutorName} · {g.size} talaba{g.faculty ? ` · ${g.faculty}` : ""}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="primary" loading={pending} iconLeft="plus">Havola yaratish</Button>
        <Button type="submit" name="all" value="1" variant="secondary" loading={pending} disabled={!groups.length} onClick={(e) => {
          if (!window.confirm(`${groups.length} ta guruh uchun havola yaratilsinmi? Mavjud faol havolalar bekor qilinadi.`)) e.preventDefault();
        }}>Barcha guruhlar ({groups.length})</Button>
      </form>
      {loopback && state?.links.length ? (
        <Alert tone="warning">Havolalar faqat shu kompyuterda ochiladi (127.0.0.1). Talabalar telefonidan ishlashi uchun server domeni kerak (Q-01).</Alert>
      ) : null}
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {state?.links.length ? (
        <div className="flex flex-col gap-2 rounded-md border border-warning-line bg-warning-soft p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-fg">Havola bir marta ko&apos;rsatiladi. Yo&apos;qotsangiz yangisini yarating ({state.links.length} ta).</p>
            <Button
              size="sm"
              variant="secondary"
              iconLeft="download"
              onClick={() =>
                downloadCsv(csvFilename("survey-links"), toCsv(["Guruh", "Tyutor", "Max javob", "Havola"], state.links.map((l) => [l.groupName, l.tutorName, l.maxUses, l.url])))
              }
            >
              CSV
            </Button>
          </div>
          <ul className="flex max-h-80 flex-col gap-1 overflow-auto text-xs">
            {state.links.map((l) => (
              <li key={l.url} className="flex flex-wrap items-center gap-2">
                <span className="min-w-40 font-medium text-fg">{l.groupName}</span>
                <span className="text-muted">{l.tutorName} · max {l.maxUses}</span>
                <code className="break-all rounded bg-surface px-1.5 py-0.5 text-fg">{l.url}</code>
                <Button size="xs" variant="ghost" iconLeft="copy" onClick={() => copy(l.url)}>{copied === l.url ? "Nusxalandi" : "Nusxalash"}</Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
