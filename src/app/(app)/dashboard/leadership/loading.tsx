import { ListPageSkeleton } from "@/components/dashboard/PageBits";

export default function Loading() {
  return <ListPageSkeleton cards={6} rows={10} />;
}
