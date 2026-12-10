import { Badge, Card, StatCard, StatGrid, Table, formatDateTime, formatNumber, type Column } from "@/components/ui";
import { relativeTime } from "./relative";
import type { HemisRequestsDto } from "./types";

/*
 * HEMIS so'rovlari kuzatuvi (BRIEF qoida 8, ARCHITECTURE §10.1): so'rov/daq, oxirgi 429, limit RPS, circuit holati.
 * Sof SVG ustun grafik (DESIGN §7.4 — kutubxonasiz) + screen reader uchun jadval. Server Component.
 */

const fmtRps = (v: number) => formatNumber(v, { maximumFractionDigits: 2 });

export function HemisRequestsSummary({ data, now }: { data: HemisRequestsDto; now?: number }) {
  const last = data.perMinute.at(-1);
  const util = data.limitRps > 0 ? data.currentRps / data.limitRps : 0;
  return (
    <StatGrid>
      <StatCard label="So'rovlar / daq (oxirgi)" value={formatNumber(last?.total ?? 0)} icon="activity" tone="primary" />
      <StatCard
        label="Joriy tezlik"
        value={`${fmtRps(data.currentRps)}/s`}
        unit={`limit ${fmtRps(data.limitRps)}/s`}
        icon="barChart"
        tone={util >= 0.9 ? "danger" : util >= 0.7 ? "warning" : "success"}
        split={[
          { label: "Cho'qqi", value: `${fmtRps(data.peakRps)}/s` },
          { label: "Parallel", value: `≤ ${data.maxConcurrency}` },
        ]}
      />
      <StatCard label="Oxirgi 429" value={relativeTime(data.last429At, now)} unit={data.last429At ? formatDateTime(data.last429At) : "qayd etilmagan"} icon="alert" tone={data.last429At ? "warning" : "neutral"} />
      <StatCard
        label="Circuit breaker"
        value={data.circuit === "open" ? "Ochiq — pauza" : "Yopiq"}
        unit={data.circuit === "open" && data.pausedUntil ? `${formatDateTime(data.pausedUntil)} gacha` : "chaqiruvlar ruxsat etilgan"}
        icon="shield"
        tone={data.circuit === "open" ? "danger" : "success"}
      />
    </StatGrid>
  );
}

function PerMinuteChart({ data }: { data: HemisRequestsDto }) {
  const W = 720;
  const H = 160;
  const pad = { l: 36, r: 8, t: 10, b: 22 };
  const limitPerMin = data.limitRps * 60;
  const maxY = Math.max(limitPerMin * 1.1, ...data.perMinute.map((p) => p.total), 1);
  const n = data.perMinute.length || 1;
  const bw = (W - pad.l - pad.r) / n;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / maxY);
  const ticks = [0, Math.round(maxY / 2), Math.round(maxY)];
  const hhmm = (iso: string) => formatDateTime(iso).slice(-5);

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-44 w-full" role="img" aria-labelledby="hemis-chart-t hemis-chart-d">
        <title id="hemis-chart-t">HEMIS so&apos;rovlari daqiqa bo&apos;yicha</title>
        <desc id="hemis-chart-d">
          Oxirgi {data.windowMinutes} daqiqa; limit {limitPerMin} so&apos;rov/daq ({data.limitRps}/s). 429 bo&apos;lgan daqiqalar:{" "}
          {data.perMinute.filter((p) => p.rate429 > 0).map((p) => hhmm(p.at)).join(", ") || "yo'q"}.
        </desc>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--te-chart-grid)" strokeWidth={1} />
            <text x={pad.l - 6} y={y(t) + 3} textAnchor="end" fontSize={10} fill="var(--te-chart-axis)">
              {t}
            </text>
          </g>
        ))}
        {data.perMinute.map((p, i) => (
          <rect
            key={p.at}
            x={pad.l + i * bw + 1}
            y={y(p.total)}
            width={Math.max(1, bw - 2)}
            height={Math.max(0, H - pad.b - y(p.total))}
            rx={1.5}
            fill={p.rate429 > 0 ? "var(--te-danger)" : p.errors5xx > 0 ? "var(--te-warning)" : "var(--te-primary)"}
          />
        ))}
        <line x1={pad.l} x2={W - pad.r} y1={y(limitPerMin)} y2={y(limitPerMin)} stroke="var(--te-danger)" strokeWidth={1.5} strokeDasharray="5 4" />
        <text x={W - pad.r} y={y(limitPerMin) - 4} textAnchor="end" fontSize={10} fill="var(--te-danger)">
          limit {limitPerMin}/daq
        </text>
        {[0, Math.floor(n / 2), n - 1].map((i) =>
          data.perMinute[i] ? (
            <text key={i} x={pad.l + i * bw + bw / 2} y={H - 6} textAnchor="middle" fontSize={10} fill="var(--te-chart-axis)">
              {hhmm(data.perMinute[i].at)}
            </text>
          ) : null,
        )}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-3 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-xs bg-primary" />so&apos;rovlar</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-xs bg-danger" />429 bo&apos;lgan daqiqa</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-xs bg-warning" />5xx</span>
      </figcaption>
    </figure>
  );
}

type Top = HemisRequestsDto["top"][number];
const topColumns: Column<Top>[] = [
  { id: "path", header: "Endpoint", cell: (r) => <code className="text-xs">{r.path}</code>, truncate: true },
  { id: "count", header: "So'rovlar", align: "end", cell: (r) => <span className="te-num">{formatNumber(r.count)}</span> },
  { id: "avg", header: "O'rtacha", align: "end", cell: (r) => <span className="te-num">{formatNumber(r.avgMs)} ms</span> },
  { id: "429", header: "429", align: "end", cell: (r) => (r.rate429 ? <Badge tone="danger" size="sm">{r.rate429}</Badge> : <span className="text-subtle">0</span>) },
];

export function HemisRequestsPanel({ data, now }: { data: HemisRequestsDto; now?: number }) {
  return (
    <div className="flex flex-col gap-4">
      <HemisRequestsSummary data={data} now={now} />
      <Card title="So'rovlar / daqiqa" subtitle={`Oxirgi ${data.windowMinutes} daqiqa · jarayonlararo yagona limitator (HEMIS_MAX_RPS = ${data.limitRps})`}>
        <PerMinuteChart data={data} />
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-link">Jadval ko&apos;rinishi</summary>
          <div className="mt-2 max-h-64 overflow-auto">
            <table className="w-full text-xs">
              <caption className="sr-only">Daqiqa bo&apos;yicha HEMIS so&apos;rovlari</caption>
              <thead>
                <tr className="text-left text-muted">
                  <th scope="col" className="py-1 font-medium">Vaqt</th>
                  <th scope="col" className="py-1 text-right font-medium">So&apos;rov</th>
                  <th scope="col" className="py-1 text-right font-medium">429</th>
                  <th scope="col" className="py-1 text-right font-medium">5xx</th>
                </tr>
              </thead>
              <tbody className="te-num">
                {data.perMinute.map((p) => (
                  <tr key={p.at} className="border-t border-line-subtle">
                    <td className="py-1">{formatDateTime(p.at).slice(-5)}</td>
                    <td className="py-1 text-right">{p.total}</td>
                    <td className="py-1 text-right">{p.rate429}</td>
                    <td className="py-1 text-right">{p.errors5xx}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Card>
      <Card title="Eng ko'p chaqirilgan endpointlar" padding="none">
        <Table caption="HEMIS endpointlari (top)" columns={topColumns} rows={data.top} getRowId={(r) => r.path} density="compact" />
      </Card>
    </div>
  );
}
