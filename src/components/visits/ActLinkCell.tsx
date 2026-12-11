"use client";

import Link from "next/link";
import type { VisitDto } from "@/server/visits";
import { useVisitModal } from "./VisitModalShell";

/**
 * D-127: jadvallardagi "Hujjat" katagi — qabul qilingan tashrif: "Hujjatni ko'rish (№)" → modal "Akt" tabida (`?visit=<id>&view=act`,
 * `/visits` da `mview=act`), yangi oynada emas; pending → "tasdiqlangach"; qolganlari "—".
 */
export function ActLinkCell({ v, number }: { v: VisitDto; number: string | undefined }) {
  const { hrefFor, mark } = useVisitModal();
  if (number)
    return (
      <Link
        href={hrefFor(v.id, "act")}
        scroll={false}
        onClick={(e) => {
          e.stopPropagation();
          mark();
        }}
        className="inline-flex flex-col text-link hover:underline"
        title={`Akt № ${number}`}
        data-testid="act-open-link"
      >
        <span className="whitespace-nowrap">Hujjatni ko&apos;rish</span>
        <span className="te-num whitespace-nowrap text-2xs text-muted">№ {number}</span>
      </Link>
    );
  return <span className="text-2xs text-subtle">{v.review.status === "pending" ? "tasdiqlangach" : "—"}</span>;
}
