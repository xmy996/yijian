/**
 * 「社区治理战报」长图 Canvas 绘制。
 * 与 React 解耦：同一套排版既用于页面预览，也用于下载保存。
 */

export const WAR_WIDTH = 360;
export const WAR_PADDING = 24;
const SERIF = '"Noto Serif SC","Source Han Serif SC","Songti SC",STSong,SimSun,serif';
const SANS = '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';

const COLORS = {
  paper: "#fffaf0",
  ink: "#2f2a25",
  muted: "#8a7f72",
  faint: "#c0b3a1",
  line: "#ecdfcc",
  orange: "#c2410c",
  orangeSoft: "#fff1e2",
  teal: "#0f766e",
  tealSoft: "#e6f4f1",
};

export interface WarReportModel {
  community_name: string;
  month_label: string;
  stats: { total_issues: number; consensus_count: number; closed_count: number };
  facts: string[];
}

function setFont(ctx: CanvasRenderingContext2D, size: number, weight: number | string, family = SERIF) {
  ctx.font = `${weight} ${size}px ${family}`;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const char of text) {
    const next = current + char;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = char;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** 量出长图高度（绘制前调用，用于设置 canvas 高度）。 */
export function measureWarReport(ctx: CanvasRenderingContext2D, model: WarReportModel): number {
  let y = 0;
  y += 92; // 头部
  y += 104; // 三格数据
  y += 34; // 小标题
  setFont(ctx, 12, 400, SANS);
  const contentWidth = WAR_WIDTH - WAR_PADDING * 2 - 8;
  const factLines = model.facts.length > 0 ? model.facts : ["本月暂无已办结事项，欢迎发起第一个议题。"];
  for (const fact of factLines) y += wrap(ctx, `· ${fact}`, contentWidth).length * 19 + 6;
  y += 24; // 间距
  y += 108; // 二维码块
  y += 54; // 页脚
  return Math.max(560, Math.round(y + WAR_PADDING));
}

/**
 * 绘制战报长图。调用方负责按 measureWarReport 的结果设置 canvas 高度。
 * 返回实际绘制高度。
 */
export function drawWarReport(
  ctx: CanvasRenderingContext2D,
  model: WarReportModel,
  qrImage?: CanvasImageSource | null
): number {
  const height = measureWarReport(ctx, model);
  const contentWidth = WAR_WIDTH - WAR_PADDING * 2;

  // 底色
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, WAR_WIDTH, height);

  // 顶部暖色带
  const grad = ctx.createLinearGradient(0, 0, WAR_WIDTH, 92);
  grad.addColorStop(0, "#fff1e2");
  grad.addColorStop(1, "#e6f4f1");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, WAR_WIDTH, 92);
  ctx.fillStyle = COLORS.orange;
  ctx.fillRect(0, 90, WAR_WIDTH, 2);

  // 头部
  setFont(ctx, 10, 600, SANS);
  ctx.fillStyle = COLORS.orange;
  ctx.fillText("议见 · 社区治理战报", WAR_PADDING, 28);

  setFont(ctx, 20, 700);
  ctx.fillStyle = COLORS.ink;
  ctx.fillText(`${model.community_name}`, WAR_PADDING, 54, contentWidth);

  setFont(ctx, 11, 400, SANS);
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(`${model.month_label} · 议事工作纪实`, WAR_PADDING, 74);

  // 三格数据
  const cardTop = 108;
  const gap = 8;
  const cardWidth = (contentWidth - gap * 2) / 3;
  const items = [
    { value: model.stats.total_issues, label: "讨论议题", color: COLORS.orange },
    { value: model.stats.consensus_count, label: "达成共识", color: COLORS.teal },
    { value: model.stats.closed_count, label: "结案件数", color: COLORS.ink },
  ];
  items.forEach((item, index) => {
    const x = WAR_PADDING + index * (cardWidth + gap);
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, x, cardTop, cardWidth, 84, 10);
    ctx.fill();
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 1;
    ctx.stroke();

    setFont(ctx, 26, 700, SANS);
    ctx.fillStyle = item.color;
    ctx.textAlign = "center";
    ctx.fillText(String(item.value), x + cardWidth / 2, cardTop + 44);
    setFont(ctx, 10, 400, SANS);
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(item.label, x + cardWidth / 2, cardTop + 64);
    ctx.textAlign = "left";
  });

  // 实事列表
  let y = cardTop + 84 + 34;
  setFont(ctx, 13, 700);
  ctx.fillStyle = COLORS.ink;
  ctx.fillText("本月办的实事", WAR_PADDING, y - 10);
  ctx.fillStyle = COLORS.line;
  ctx.fillRect(WAR_PADDING, y - 4, contentWidth, 1);
  y += 16;

  const facts = model.facts.length > 0 ? model.facts : ["本月暂无已办结事项，欢迎发起第一个议题。"];
  setFont(ctx, 12, 400, SANS);
  for (const fact of facts) {
    const lines = wrap(ctx, `· ${fact}`, contentWidth - 8);
    for (const line of lines) {
      ctx.fillStyle = COLORS.ink;
      ctx.fillText(line, WAR_PADDING + 2, y);
      y += 19;
    }
    y += 6;
  }

  // 二维码与行动号召
  y += 12;
  const qrSize = 84;
  ctx.fillStyle = "#ffffff";
  roundRect(ctx, WAR_PADDING, y, qrSize, qrSize, 10);
  ctx.fill();
  ctx.strokeStyle = COLORS.line;
  ctx.stroke();
  if (qrImage) {
    ctx.drawImage(qrImage, WAR_PADDING + 6, y + 6, qrSize - 12, qrSize - 12);
  } else {
    setFont(ctx, 10, 400, SANS);
    ctx.fillStyle = COLORS.faint;
    ctx.fillText("二维码", WAR_PADDING + 22, y + 46);
  }

  setFont(ctx, 14, 700);
  ctx.fillStyle = COLORS.teal;
  ctx.fillText("扫码参与社区议事", WAR_PADDING + qrSize + 14, y + 34);
  setFont(ctx, 10, 400, SANS);
  ctx.fillStyle = COLORS.muted;
  ctx.fillText("有分歧，摆在桌面上谈；", WAR_PADDING + qrSize + 14, y + 54);
  ctx.fillText("谈拢了，就写成任务去办。", WAR_PADDING + qrSize + 14, y + 70);

  // 页脚
  const footerY = y + qrSize + 34;
  ctx.fillStyle = COLORS.line;
  ctx.fillRect(WAR_PADDING, footerY - 14, contentWidth, 1);
  setFont(ctx, 10, 400, SANS);
  ctx.fillStyle = COLORS.faint;
  ctx.fillText("数据来自社区真实议事记录 · 少数意见一并存档", WAR_PADDING, footerY + 2);
  setFont(ctx, 11, 700);
  ctx.fillStyle = COLORS.orange;
  ctx.fillText("议见，直到谈拢。", WAR_PADDING, footerY + 20);

  return height;
}
