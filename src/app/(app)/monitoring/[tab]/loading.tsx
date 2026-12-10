import { ListPageSkeleton } from "@/components/dashboard/PageBits";

export default function Loading() {
  return <ListPageSkeleton cards={4} rows={10} />;
}
