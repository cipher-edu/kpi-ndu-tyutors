import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div className="flex min-h-dvh flex-col gap-4 bg-bg p-5" aria-busy="true" aria-label="Taqdimot yuklanmoqda">
      <Skeleton height={44} />
      <div className="grid gap-3 sm:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} height={110} />
        ))}
      </div>
      <Skeleton height={360} />
    </div>
  );
}
