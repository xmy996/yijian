import { Skeleton } from "@/components/ui/skeleton";

/** 议见厅骨架：三栏轮廓占位，从广场点进来时不会白屏 */
export default function RoomLoading() {
  return (
    <div aria-busy="true" aria-label="正在加载议见厅" className="lg:flex lg:h-[calc(100dvh-56px)] lg:flex-col">
      <div className="border-b border-orange-100 bg-[#fffbf5] px-4 py-3">
        <Skeleton className="h-5 w-64 max-w-full" />
        <Skeleton className="mt-2 h-3 w-40" />
      </div>
      <div className="flex flex-1 gap-0 overflow-hidden">
        <aside className="hidden w-60 shrink-0 space-y-3 border-r border-gray-100 bg-white p-4 lg:block">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-10 rounded-xl" />
          <Skeleton className="h-10 rounded-xl" />
        </aside>
        <main className="min-w-0 flex-1 space-y-3 px-4 py-4">
          <Skeleton className="h-16 w-3/4 rounded-2xl" />
          <Skeleton className="ml-auto h-14 w-2/3 rounded-2xl" />
          <Skeleton className="h-20 w-4/5 rounded-2xl" />
          <Skeleton className="ml-auto h-14 w-1/2 rounded-2xl" />
        </main>
        <aside className="hidden w-72 shrink-0 space-y-3 border-l border-gray-100 bg-white p-4 lg:block">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </aside>
      </div>
    </div>
  );
}
