export const PAGE_W = 1600;
export const PAGE_H = 900;

export type Point = [x: number, y: number, pressure: number, tMs: number];
export type Background = "plain" | "grid" | "dots" | "lines";
export type ShapeType = "text" | "line" | "arrow" | "rect" | "ellipse" | "connector" | "image";

export type BoardPage = {
  id: string;
  position: number;
  title: string | null;
  background: Background;
  backgroundAssetId: string | null;
  sourceSlideId: string | null;
  createdAtMs: number;
  deletedAtMs?: number | null;
};

export type StrokeEl = {
  kind: "stroke";
  id: string;
  pageId: string;
  tool: "pen" | "highlighter";
  color: string;
  width: number;
  opacity: number;
  points: Point[];
  inputType: "pen" | "touch" | "mouse" | null;
  startedAtMs: number;
  endedAtMs: number;
  deletedAtMs: number | null;
  version: number;
};

export type Geometry = {
  x: number;
  y: number;
  w: number;
  h: number;
  x2?: number;
  y2?: number;
  startBinding?: string | null;
  endBinding?: string | null;
};

export type ObjectEl = {
  kind: "object";
  id: string;
  pageId: string;
  type: ShapeType;
  geometry: Geometry;
  style: { stroke: string; fill?: string | null; strokeWidth: number; fontSize?: number; dash?: boolean };
  text: string | null;
  assetId: string | null;
  createdAtMs: number;
  modifiedAtMs: number;
  deletedAtMs: number | null;
  version: number;
};

export type BoardElement = StrokeEl | ObjectEl;

export type Tool =
  | "pen"
  | "highlighter"
  | "eraser"
  | "select"
  | "pan"
  | "text"
  | "line"
  | "arrow"
  | "rect"
  | "ellipse"
  | "connector"
  | "laser";

export type Camera = { ox: number; oy: number; z: number };

export type Rect = { x: number; y: number; w: number; h: number };

export const COLORS = ["#111827", "#2563eb", "#dc2626", "#16a34a", "#9333ea", "#ea580c", "#0891b2", "#ffffff"];
export const HIGHLIGHT_COLORS = ["#fde047", "#86efac", "#93c5fd", "#f9a8d4", "#fdba74"];
export const WIDTHS = [2, 4, 7, 12];

/** Board ops sent to the server (mirrors boardOpSchema). */
export type BoardOp =
  | { op: "page.upsert"; opId: string; page: BoardPage }
  | { op: "page.activate"; opId: string; pageId: string; atMs: number }
  | { op: "page.clear"; opId: string; pageId: string; atMs: number }
  | { op: "stroke.upsert"; opId: string; stroke: Omit<StrokeEl, "kind"> }
  | { op: "object.upsert"; opId: string; object: Omit<ObjectEl, "kind"> };

export function toOp(el: BoardElement): BoardOp {
  const opId = `${el.id}:${el.version}`;
  if (el.kind === "stroke") {
    const { kind: _k, ...stroke } = el;
    return { op: "stroke.upsert", opId, stroke };
  }
  const { kind: _k, ...object } = el;
  return { op: "object.upsert", opId, object };
}
