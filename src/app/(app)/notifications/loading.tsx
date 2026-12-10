import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <span className="te-sr-only">Yuklanmoqda…</span>
      <Skeleton width={220} height={28} />
      <div className="overflow-hidden rounded-card border border-line bg-surface">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-start gap-3 border-b border-line-subtle px-4 py-4 last:border-b-0">
            <Skeleton width={36} height={36} radius={999} />
            <div className="flex-1">
              <Skeleton width="55%" height={12} />
              <Skeleton width="80%" height={10} className="mt-2" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
