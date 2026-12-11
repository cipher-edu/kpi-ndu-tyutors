import { qrMatrix, qrSvgPath } from "@/server/visits/qr";

/** D-126: paketsiz QR (server komponent, SVG). EC M, bayt rejimi; sokin zona 4 modul. */
export function QrCode({ text, size = 132, label }: { text: string; size?: number; label: string }) {
  const q = qrMatrix(text);
  const { d, viewBox } = qrSvgPath(q);
  return (
    <svg role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${viewBox} ${viewBox}`} shapeRendering="crispEdges" data-testid="act-qr" data-qr-version={q.version}>
      <rect width={viewBox} height={viewBox} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
