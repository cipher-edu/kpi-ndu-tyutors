import { ListPageSkeleton } from "@/components/dashboard/PageBits";

/** D-131: sahifa yuklanayotganda skelet (oq ekran o'rniga). */
export default function Loading() {
  return <ListPageSkeleton cards={0} rows={8} />;
}
