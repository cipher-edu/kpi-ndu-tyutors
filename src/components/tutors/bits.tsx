import { formatPercent } from "@/components/ui";
import { zoneOf, ZONE_DEFAULTS } from "@/components/ui/zone";
import { ZoneValue } from "@/components/dashboard/charts";

/** Tashrif qamrovi foizi + zone nuqtasi (DESIGN §3). */
export function Coverage({ value }: { value: number | null }) {
  const z = zoneOf(value, ZONE_DEFAULTS.visitCoverage);
  return <ZoneValue zone={z}>{formatPercent(value, 0)}</ZoneValue>;
}
