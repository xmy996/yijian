import { Skeleton } from "@/components/ui/skeleton";

/** 议题广场骨架：与真实网格同尺寸，路由切换时不会白屏 */
export default function IssuesLoading() {
  return (
    <main
      aria-busy="true"
      aria-label="正在加载议题广场"
      className="mx-auto w-full max-w-[1200px] px-4 pb-16 pt-6 sm:px-6 sm:pt-8"
    >
      <section className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-3 w-80 max-w-full" />
          </div>
          <Skeleton className="h-10 w-32 rounded-full" />
        </div>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <Skeleton className="h-11 flex-1 rounded-full" />
          <Skeleton className="h-11 w-64 rounded-full" />
        </div>
      </section>

      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="rounded-3xl bg-white/70 p-5 shadow-sm">
            <div className="flex items-center gap-2.5">
              <Skeleton className="h-10 w-10 rounded-xl" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
            <Skeleton className="mt-3 h-5 w-4/5" />
            <Skeleton className="mt-2 h-3 w-2/3" />
            <Skeleton className="mt-4 h-16 rounded-2xl" />
            <Skeleton className="mt-4 h-10 rounded-xl" />
          </div>
        ))}
      </div>
    </main>
  );
}
