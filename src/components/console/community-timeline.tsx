import Link from "next/link";
import { TIMELINE_TAG_META, type TimelineItem } from "@/lib/effectiveness";

interface Props {
  items: TimelineItem[];
  emptyHint?: string;
}

/** 垂直时间线：每个节点带结果标签，可点击查看《红头议事纪要》。 */
export function CommunityTimeline({ items, emptyHint }: Props) {
  if (items.length === 0) {
    return (
      <p className="mt-3 rounded-lg border border-dashed border-orange-200 p-3 text-xs text-stone-500">
        {emptyHint ?? "还没有已结案或休会的议题。完成一次闭环后，这里会成为社区的历史记忆。"}
      </p>
    );
  }

  return (
    <ol className="relative mt-3 space-y-5 border-l-2 border-orange-100 pl-5">
      {items.map((item) => {
        const meta = TIMELINE_TAG_META[item.tag];
        const date = item.closed_at ?? item.updated_at;
        return (
          <li key={item.id} className="relative">
            <span
              className={`absolute -left-[27px] flex h-4 w-4 items-center justify-center rounded-full border-2 border-white ${
                item.tag === "consensus"
                  ? "bg-teal-500"
                  : item.tag === "failed"
                    ? "bg-rose-500"
                    : item.tag === "paused"
                      ? "bg-amber-500"
                      : "bg-slate-400"
              }`}
            />
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-black/45">
              <time>{new Date(date).toLocaleDateString("zh-CN")}</time>
              <span className={`rounded-full px-2 py-0.5 text-[11px] ${meta.className}`}>
                {meta.emoji} {meta.label}
              </span>
              {item.cycle_days != null && (
                <span className="text-black/40">历时 {item.cycle_days} 天</span>
              )}
            </div>
            <p className="mt-1 font-medium text-black/85">{item.title}</p>
            <div className="mt-1 flex flex-wrap gap-3 text-xs">
              <Link href={`/issue/${item.id}/minutes`} className="text-orange-700 hover:underline">
                查看红头纪要 →
              </Link>
              <Link href={`/issue/${item.id}/room`} className="text-black/50 hover:text-black">
                进入议见厅 →
              </Link>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
