"use client";

import { useActionState } from "react";
import { Alert, Button } from "@/components/ui";
import { linkTelegramAction, type LinkState } from "./actions";

/** D-121 · "Telegram'ni ulash": bir martalik deep-link (15 daqiqa). */
export function TelegramLinkButton({ disabled, relink }: { disabled?: boolean; relink?: boolean }) {
  const [st, action, pending] = useActionState<LinkState>(linkTelegramAction, { status: "idle" });
  return (
    <div className="flex flex-col gap-3">
      <form action={action}>
        <Button type="submit" variant={relink ? "secondary" : "primary"} iconLeft="mail" loading={pending} disabled={disabled}>
          {relink ? "Boshqa chatga qayta ulash" : "Telegram'ni ulash"}
        </Button>
      </form>
      {st.status === "ok" && st.url ? (
        <Alert tone="info" title="Havola tayyor (15 daqiqa amal qiladi, bir martalik)">
          <p className="m-0">Havolani oching va botda &quot;Start&quot; tugmasini bosing:</p>
          <a href={st.url} target="_blank" rel="noopener noreferrer" className="mt-1 block break-all font-mono text-link underline">
            {st.url}
          </a>
          <p className="m-0 mt-1 text-xs">Bog&apos;langach sahifani yangilang.</p>
        </Alert>
      ) : null}
      {st.status === "error" ? <Alert tone="warning">{st.message}</Alert> : null}
    </div>
  );
}
