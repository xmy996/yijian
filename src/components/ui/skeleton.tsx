/**
 * 通用骨架屏：数据加载时用与真实内容同尺寸的灰块占位，
 * 避免白屏和转圈带来的“卡住了”错觉。所有骨架都带 aria-busy 标记。
 */

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-lg bg-orange-100/70 ${className}`} />;
}

export function IssueListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <ul aria-busy="true" aria-label="正在加载议题" className="mt-4 grid gap-3">
      {Array.from({ length: rows }).map((_, index) => (
        <li key={index} className="rounded-2xl bg-white/70 p-4 shadow-sm">
          <div className="flex items-center gap-4">
            <Skeleton className="h-11 w-11 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap gap-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-20 rounded-full" />
                <Skeleton className="h-4 w-16 rounded-full" />
              </div>
              <Skeleton className="h-3 w-3/4" />
            </div>
            <Skeleton className="hidden h-8 w-16 sm:block" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function MePageSkeleton() {
  return (
    <div aria-busy="true" aria-label="正在加载个人主页" className="mt-6 space-y-4">
      <section className="rounded-3xl bg-white/70 p-6 shadow-sm">
        <div className="flex items-center gap-5">
          <Skeleton className="h-24 w-24 rounded-3xl" />
          <div className="min-w-0 flex-1 space-y-2.5">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-3 w-48" />
            <div className="flex gap-2">
              <Skeleton className="h-5 w-20 rounded-full" />
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
          </div>
        </div>
      </section>
      <section className="grid gap-3 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="rounded-2xl bg-white/70 p-5 shadow-sm">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-3 h-8 w-16" />
          </div>
        ))}
      </section>
      <section className="rounded-2xl bg-white/70 p-5 shadow-sm">
        <Skeleton className="h-4 w-28" />
        <div className="mt-4 space-y-3">
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      </section>
    </div>
  );
}
