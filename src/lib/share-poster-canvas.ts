/**
 * 《社区调停手记》分享长图的 Canvas 绘制核心。
 * 与 React 解耦，浏览器与 Node 校验脚本共用同一套排版，避免“截图和实际生成不一致”。
 */
import { POSTER_WIDTH, wrapParagraphWithIndent, wrapText, type PosterModel } from "@/lib/share-poster";

export const SCALE = 2;
export const WIDTH = POSTER_WIDTH;
export const PADDING = 24;
export const CONTENT_WIDTH = WIDTH - PADDING * 2;
const SERIF = '"Noto Serif SC","Source Han Serif SC","Songti SC",STSong,SimSun,serif';
const SANS = '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';

const COLORS = {
  paper: "#fffaf0",
  ink: "#2f2a25",
  muted: "#8a7f72",
  faint: "#b8aa97",
  line: "#e7d9c3",
  amber: "#92400e",
  amberDeep: "#7c2d12",
};

function font(ctx: CanvasRenderingContext2D, size: number, weight: number | string, family = SERIF) {
  ctx.font = `${weight} ${size}px ${family}`;
}

function roundedRect(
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

interface ParagraphLayout {
  kind: "lead" | "body";
  lines: string[];
  dropCap?: string;
  dropCapWidth?: number;
}

export interface PosterLayout {
  height: number;
  titleLines: string[];
  metaLines: string[];
  urlLines: string[];
  disclaimerLines: string[];
  paragraphs: ParagraphLayout[];
  closingLines: string[];
  titleTop: number;
  metaTop: number;
  dividerTop: number;
  bodyTop: number;
  closingTop: number;
  footerTop: number;
}

export function computeLayout(ctx: CanvasRenderingContext2D, model: PosterModel): PosterLayout {
  font(ctx, 24, 700);
  const titleLines = wrapText(model.title, CONTENT_WIDTH, (value) => ctx.measureText(value).width);

  font(ctx, 10, 400, SANS);
  const metaText = model.meta.join("  ·  ");
  const metaLines = wrapText(metaText, CONTENT_WIDTH, (value) => ctx.measureText(value).width);

  const titleTop = 78;
  const metaTop = titleTop + titleLines.length * 33 + 12;
  const dividerTop = metaTop + metaLines.length * 16 + 16;
  const bodyTop = dividerTop + 26;

  const paragraphs: ParagraphLayout[] = [];
  let cursor = bodyTop;
  model.paragraphs.forEach((text, index) => {
    if (index === 0 && text.length > 0) {
      font(ctx, 40, 700);
      const dropCap = Array.from(text)[0];
      const dropCapWidth = ctx.measureText(dropCap).width;
      const indent = dropCapWidth + 8;
      font(ctx, 15, 400);
      const lines = wrapParagraphWithIndent(
        Array.from(text).slice(1).join(""),
        CONTENT_WIDTH - indent,
        CONTENT_WIDTH,
        (value) => ctx.measureText(value).width
      );
      paragraphs.push({ kind: "lead", lines, dropCap, dropCapWidth });
      cursor += lines.length * 26 + 13;
      return;
    }
    font(ctx, 15, 400);
    const lines = wrapText(text, CONTENT_WIDTH, (value) => ctx.measureText(value).width);
    paragraphs.push({ kind: "body", lines });
    cursor += lines.length * 26 + 13;
  });

  const closingTop = cursor + 1;
  font(ctx, 12.5, 400);
  const closingLines = wrapText(model.closing, CONTENT_WIDTH - 24, (value) => ctx.measureText(value).width);
  const closingHeight = closingLines.length * 21 + 22;

  const footerTop = closingTop + closingHeight + 30;
  font(ctx, 8.5, 400, SANS);
  const urlLines = wrapText(model.qr_url, CONTENT_WIDTH - 96, (value) => ctx.measureText(value).width).slice(0, 3);
  const disclaimerLines = wrapText(model.footer_note, CONTENT_WIDTH, (value) => ctx.measureText(value).width);

  const footerHeight = 88;
  const disclaimerTop = footerTop + footerHeight + 16;
  const height = disclaimerTop + disclaimerLines.length * 13 + 26;

  return {
    height,
    titleLines,
    metaLines,
    urlLines,
    disclaimerLines,
    paragraphs,
    closingLines,
    titleTop,
    metaTop,
    dividerTop,
    bodyTop,
    closingTop,
    footerTop,
  };
}

export function drawPoster(
  ctx: CanvasRenderingContext2D,
  model: PosterModel,
  layout: PosterLayout,
  qr: CanvasImageSource | null,
  communityInitial: string
) {
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, WIDTH, layout.height);
  ctx.fillStyle = COLORS.amberDeep;
  ctx.fillRect(0, 0, WIDTH, 5);

  // 右上角淡墨“手记”，给长图一点纸面质感
  ctx.save();
  ctx.globalAlpha = 0.05;
  font(ctx, 64, 700);
  ctx.fillStyle = COLORS.amber;
  ctx.textAlign = "right";
  ctx.fillText("手记", WIDTH - PADDING, 96);
  ctx.restore();
  ctx.textAlign = "left";

  // 社区标识：圆形印章 + 社区名
  const logoX = PADDING + 13;
  const logoY = 38;
  ctx.beginPath();
  ctx.arc(logoX, logoY, 13, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.amber;
  ctx.fill();
  font(ctx, 13, 700);
  ctx.fillStyle = "#fff7ea";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(communityInitial, logoX, logoY + 0.5);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  font(ctx, 12.5, 700, SANS);
  ctx.fillStyle = COLORS.ink;
  ctx.fillText(model.community_name, PADDING + 32, 35);
  font(ctx, 8.5, 400, SANS);
  ctx.fillStyle = COLORS.muted;
  ctx.fillText("NONFICTION · 真实议事记录", PADDING + 32, 49);

  // 标题
  font(ctx, 24, 700);
  ctx.fillStyle = COLORS.ink;
  layout.titleLines.forEach((line, index) => {
    ctx.fillText(line, PADDING, layout.titleTop + index * 33);
  });

  // 事实行
  font(ctx, 10, 400, SANS);
  ctx.fillStyle = COLORS.muted;
  layout.metaLines.forEach((line, index) => {
    ctx.fillText(line, PADDING, layout.metaTop + index * 16);
  });

  // 分隔线与小菱形
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PADDING, layout.dividerTop + 0.5);
  ctx.lineTo(WIDTH - PADDING, layout.dividerTop + 0.5);
  ctx.stroke();
  ctx.fillStyle = COLORS.amber;
  ctx.save();
  ctx.translate(WIDTH / 2, layout.dividerTop);
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-3, -3, 6, 6);
  ctx.restore();

  // 正文
  let cursor = layout.bodyTop;
  layout.paragraphs.forEach((paragraph) => {
    if (paragraph.kind === "lead" && paragraph.dropCap) {
      const indent = (paragraph.dropCapWidth ?? 0) + 8;
      font(ctx, 40, 700);
      ctx.fillStyle = COLORS.amber;
      ctx.fillText(paragraph.dropCap, PADDING, cursor + 30);
      font(ctx, 15, 400);
      ctx.fillStyle = COLORS.ink;
      paragraph.lines.forEach((line, index) => {
        ctx.fillText(line, PADDING + (index === 0 ? indent : 0), cursor + 19 + index * 26);
      });
      cursor += paragraph.lines.length * 26 + 13;
      return;
    }
    font(ctx, 15, 400);
    ctx.fillStyle = COLORS.ink;
    paragraph.lines.forEach((line, index) => {
      ctx.fillText(line, PADDING, cursor + 19 + index * 26);
    });
    cursor += paragraph.lines.length * 26 + 13;
  });

  // 收尾语
  const closingHeight = layout.closingLines.length * 21 + 22;
  ctx.fillStyle = "rgba(255,255,255,0.66)";
  roundedRect(ctx, PADDING, layout.closingTop, CONTENT_WIDTH, closingHeight, 8);
  ctx.fill();
  ctx.fillStyle = COLORS.amber;
  ctx.fillRect(PADDING, layout.closingTop + 8, 3, closingHeight - 16);
  font(ctx, 12.5, 400);
  ctx.fillStyle = "#5d5146";
  layout.closingLines.forEach((line, index) => {
    ctx.fillText(line, PADDING + 13, layout.closingTop + 18 + index * 21);
  });

  // 页脚：二维码 + 链接 + 水印
  ctx.strokeStyle = COLORS.line;
  ctx.beginPath();
  ctx.moveTo(PADDING, layout.footerTop - 10.5);
  ctx.lineTo(WIDTH - PADDING, layout.footerTop - 10.5);
  ctx.stroke();

  const qrSize = 88;
  const qrX = WIDTH - PADDING - qrSize;
  const qrY = layout.footerTop;
  ctx.fillStyle = "#ffffff";
  roundedRect(ctx, qrX, qrY, qrSize, qrSize, 6);
  ctx.fill();
  ctx.strokeStyle = COLORS.line;
  roundedRect(ctx, qrX + 0.5, qrY + 0.5, qrSize - 1, qrSize - 1, 6);
  ctx.stroke();
  if (qr) {
    ctx.drawImage(qr, qrX + 6, qrY + 6, qrSize - 12, qrSize - 12);
  } else {
    ctx.setLineDash([4, 3]);
    roundedRect(ctx, qrX + 7.5, qrY + 7.5, qrSize - 15, qrSize - 15, 4);
    ctx.stroke();
    ctx.setLineDash([]);
    font(ctx, 8.5, 400, SANS);
    ctx.fillStyle = COLORS.faint;
    ctx.textAlign = "center";
    ctx.fillText("二维码", qrX + qrSize / 2, qrY + 42);
    ctx.fillText("暂不可用", qrX + qrSize / 2, qrY + 55);
    ctx.textAlign = "left";
  }

  font(ctx, 10.5, 700, SANS);
  ctx.fillStyle = COLORS.ink;
  ctx.fillText("扫码阅读完整议事过程", PADDING, layout.footerTop + 15);
  font(ctx, 8, 400, SANS);
  ctx.fillStyle = COLORS.muted;
  layout.urlLines.forEach((line, index) => {
    ctx.fillText(line, PADDING, layout.footerTop + 31 + index * 12);
  });
  font(ctx, 12, 700);
  ctx.fillStyle = COLORS.amber;
  ctx.fillText(model.watermark, PADDING, layout.footerTop + 82);

  // 免责声明
  const disclaimerTop = layout.footerTop + 88 + 16;
  font(ctx, 8.5, 400, SANS);
  ctx.fillStyle = COLORS.faint;
  layout.disclaimerLines.forEach((line, index) => {
    ctx.fillText(line, PADDING, disclaimerTop + 10 + index * 13);
  });
}
