import { Skeleton, SkeletonTable } from "@/components/ui";

export default function SettingsLoading() {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton width="35%" height={28} />
      <SkeletonTable rows={6} columns={5} />
    </div>
  );
}
