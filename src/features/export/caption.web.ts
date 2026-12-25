import { CaptionStyle, Cut } from '@/domain/exportPlan';

const FONT = '-apple-system, "SF Pro Display", "Segoe UI", Roboto, sans-serif';
const MAX_WIDTH = 0.86;
const PAD = { x: 0.7, y: 0.45 };
const GAP = 0.25;

/** The reason and score on a dark rounded plate. Long names shrink to fit instead of being cut. */
export function drawCaption(ctx: OffscreenCanvasRenderingContext2D, caption: NonNullable<Cut['caption']>, style: CaptionStyle, width: number): void {
  const fit = (text: string, weight: number, px: number): number => {
    ctx.font = `${weight} ${px}px ${FONT}`;
    return px * Math.min(1, (width * MAX_WIDTH) / ctx.measureText(text).width);
  };
  const title = fit(caption.title, 700, style.titleSize);
  const detail = fit(caption.detail, 500, style.detailSize);
  ctx.font = `700 ${title}px ${FONT}`;
  const titleWidth = ctx.measureText(caption.title).width;
  ctx.font = `500 ${detail}px ${FONT}`;
  const textWidth = Math.max(titleWidth, ctx.measureText(caption.detail).width);
  const box = { w: textWidth + title * PAD.x * 2, h: title * (1 + GAP) + detail + title * PAD.y * 2 };
  const top = style.centerY - box.h / 2;

  ctx.fillStyle = 'rgba(11, 12, 14, 0.78)';
  ctx.beginPath();
  ctx.roundRect((width - box.w) / 2, top, box.w, box.h, title * 0.4);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#E1F53E';
  ctx.font = `700 ${title}px ${FONT}`;
  ctx.fillText(caption.title, width / 2, top + title * (PAD.y + 0.5));
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `500 ${detail}px ${FONT}`;
  ctx.fillText(caption.detail, width / 2, top + title * (PAD.y + 1 + GAP) + detail / 2);
}
