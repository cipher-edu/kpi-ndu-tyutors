import { ListPageSkeleton } from "@/components/dashboard/PageBits";

export default function Loading() {
  return <ListPageSkeleton cards={5} rows={10} />;
}
