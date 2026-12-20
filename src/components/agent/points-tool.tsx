"use client";

import { PointsMallPanel } from "@/components/points-mall-panel";

/**
 * 议小伴能力层里的积分商城：与「我的」页打开同一个完整商城面板，
 * 不再只显示一个简化列表或跳到空页。
 */
export function PointsToolCard() {
  return (
    <div data-testid="points-tool" className="rounded-3xl">
      <PointsMallPanel />
    </div>
  );
}
