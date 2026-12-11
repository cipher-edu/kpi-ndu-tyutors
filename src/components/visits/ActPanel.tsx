import { ButtonLink } from "@/components/ui";
import { ActDocument } from "./ActDocument";
import type { ActDocData } from "./act.server";

/** D-127: ilova ichidagi akt (modal tabi / tashrif sahifasi): hujjat kartasi + "Chop etish / PDF" va "QR tekshiruvi". */
export function ActPanel({ data }: { data: ActDocData | null }) {
  if (!data) return <p className="m-0 text-sm text-muted">Aktni yuklab bo&apos;lmadi.</p>;
  const actions = data.view.act ? (
    <>
      <ButtonLink href={data.printHref} target="_blank" rel="noopener" prefetch={false} variant="primary" size="sm" iconLeft="download" data-testid="act-print-link">
        Chop etish / PDF
      </ButtonLink>
      {data.verifyUrl ? (
        <ButtonLink href={data.verifyUrl} target="_blank" rel="noopener" prefetch={false} variant="secondary" size="sm" iconLeft="shield" data-testid="act-verify-link">
          QR tekshiruvi
        </ButtonLink>
      ) : null}
    </>
  ) : null;
  return <ActDocument view={data.view} verifyUrl={data.verifyUrl} university={data.university} variant="app" actions={actions} />;
}
