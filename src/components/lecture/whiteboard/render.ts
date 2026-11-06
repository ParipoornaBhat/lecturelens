import { getStroke } from "perfect-freehand";
import { bounds, isLinear, linearEnds } from "./geometry";
import { PAGE_H, PAGE_W, type Background, type BoardElement, type ObjectEl, type Rect, type StrokeEl } from "./types";

const strokeCache = new WeakMap<StrokeEl, Path2D>();

function strokePath(s: StrokeEl): Path2D {
  const cached = strokeCache.get(s);
  if (cached) return cached;
  const simulate = s.inputType !== "pen";
  const outline = getStroke(
    s.points.map(([x, y, p]) => [x, y, p]),
    {
      size: s.tool === "highlighter" ? s.width * 3 : s.width,
      thinning: s.tool === "highlighter" ? 0 : simulate ? 0.5 : 0.6,
      smoothing: 0.55,
      streamline: 0.45,
      simulatePressure: simulate && s.tool !== "highlighter",
      last: true,
      start: { cap: true },
      end: { cap: true },
    },
  );
  const path = new Path2D();
  if (outline.length) {
    path.moveTo(outline[0][0], outline[0][1]);
    for (let i = 1; i < outline.length - 1; i++) {
      const [x0, y0] = outline[i];
      const [x1, y1] = outline[i + 1];
      path.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
    }
    path.closePath();
  }
  strokeCache.set(s, path);
  return path;
}

export function drawBackground(ctx: CanvasRenderingContext2D, bg: Background, image?: HTMLImageElement | null) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  if (image?.complete && image.naturalWidth) {
    const s = Math.min(PAGE_W / image.naturalWidth, PAGE_H / image.naturalHeight);
    const w = image.naturalWidth * s;
    const h = image.naturalHeight * s;
    ctx.drawImage(image, (PAGE_W - w) / 2, (PAGE_H - h) / 2, w, h);
  }
  ctx.save();
  if (bg === "grid") {
    ctx.strokeStyle = "rgba(15,23,42,0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 40; x < PAGE_W; x += 40) { ctx.moveTo(x, 0); ctx.lineTo(x, PAGE_H); }
    for (let y = 40; y < PAGE_H; y += 40) { ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); }
    ctx.stroke();
  } else if (bg === "dots") {
    ctx.fillStyle = "rgba(15,23,42,0.18)";
    for (let x = 40; x < PAGE_W; x += 40) for (let y = 40; y < PAGE_H; y += 40) ctx.fillRect(x - 1, y - 1, 2, 2);
  } else if (bg === "lines") {
    ctx.strokeStyle = "rgba(37,99,235,0.12)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 60; y < PAGE_H; y += 48) { ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); }
    ctx.stroke();
    ctx.strokeStyle = "rgba(220,38,38,0.18)";
    ctx.beginPath();
    ctx.moveTo(110, 0);
    ctx.lineTo(110, PAGE_H);
    ctx.stroke();
  }
  ctx.restore();
}

function drawArrowHead(ctx: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number, size: number) {
  const ang = Math.atan2(by - ay, bx - ax);
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx - size * Math.cos(ang - Math.PI / 7), by - size * Math.sin(ang - Math.PI / 7));
  ctx.lineTo(bx - size * Math.cos(ang + Math.PI / 7), by - size * Math.sin(ang + Math.PI / 7));
  ctx.closePath();
  ctx.fill();
}

export function textLines(o: ObjectEl) {
  return (o.text ?? "").split("\n");
}

export function measureText(ctx: CanvasRenderingContext2D, text: string, fontSize: number) {
  ctx.save();
  ctx.font = `${fontSize}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
  const lines = text.split("\n");
  const w = Math.max(20, ...lines.map((l) => ctx.measureText(l).width));
  ctx.restore();
  return { w: w + 8, h: lines.length * fontSize * 1.25 + 8 };
}

function drawObject(ctx: CanvasRenderingContext2D, o: ObjectEl, all: Map<string, BoardElement>, images: Map<string, HTMLImageElement>) {
  ctx.save();
  ctx.strokeStyle = o.style.stroke;
  ctx.fillStyle = o.style.stroke;
  ctx.lineWidth = o.style.strokeWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (o.style.dash) ctx.setLineDash([o.style.strokeWidth * 3, o.style.strokeWidth * 2.5]);
  const g = o.geometry;

  if (isLinear(o)) {
    const [a, b] = linearEnds(o, all);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
    if (o.type !== "line") drawArrowHead(ctx, a.x, a.y, b.x, b.y, 10 + o.style.strokeWidth * 2.5);
  } else if (o.type === "rect" || o.type === "ellipse") {
    const r = bounds(o);
    ctx.beginPath();
    if (o.type === "rect") ctx.roundRect(r.x, r.y, r.w, r.h, Math.min(10, r.w / 4, r.h / 4));
    else ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
    if (o.style.fill) {
      ctx.fillStyle = o.style.fill;
      ctx.fill();
    }
    ctx.stroke();
  } else if (o.type === "text") {
    const fs = o.style.fontSize ?? 28;
    ctx.font = `${fs}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textBaseline = "top";
    textLines(o).forEach((line, i) => ctx.fillText(line, g.x + 4, g.y + 4 + i * fs * 1.25));
  } else if (o.type === "image" && o.assetId) {
    const img = images.get(o.assetId);
    if (img?.complete && img.naturalWidth) ctx.drawImage(img, g.x, g.y, g.w, g.h);
  }
  ctx.restore();
}

export function drawElements(
  ctx: CanvasRenderingContext2D,
  elements: BoardElement[],
  all: Map<string, BoardElement>,
  images: Map<string, HTMLImageElement>,
) {
  for (const el of elements) {
    if (el.deletedAtMs != null) continue;
    if (el.kind === "stroke") {
      ctx.save();
      ctx.fillStyle = el.color;
      if (el.tool === "highlighter") {
        ctx.globalAlpha = 0.38;
        ctx.globalCompositeOperation = "multiply";
      } else ctx.globalAlpha = el.opacity;
      ctx.fill(strokePath(el));
      ctx.restore();
    } else drawObject(ctx, el, all, images);
  }
}

export function drawSelection(ctx: CanvasRenderingContext2D, rects: Rect[], z: number) {
  ctx.save();
  ctx.strokeStyle = "#6366f1";
  ctx.lineWidth = 1.5 / z;
  ctx.setLineDash([5 / z, 4 / z]);
  for (const r of rects) ctx.strokeRect(r.x - 4 / z, r.y - 4 / z, r.w + 8 / z, r.h + 8 / z);
  ctx.restore();
}

/** Render a page offscreen to PNG (snapshots + export). */
export async function renderPageToBlob(
  bg: Background,
  elements: BoardElement[],
  all: Map<string, BoardElement>,
  images: Map<string, HTMLImageElement>,
  bgImage?: HTMLImageElement | null,
  scale = 1,
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = PAGE_W * scale;
  canvas.height = PAGE_H * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  drawBackground(ctx, bg, bgImage);
  drawElements(ctx, elements, all, images);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Render failed"))), "image/png"));
}
