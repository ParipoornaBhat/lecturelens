import type { BoardElement, Geometry, ObjectEl, Rect, StrokeEl } from "./types";

export function strokeBounds(s: StrokeEl): Rect {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of s.points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const pad = s.width;
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}

export function isLinear(o: ObjectEl) {
  return o.type === "line" || o.type === "arrow" || o.type === "connector";
}

export function bounds(el: BoardElement, all?: Map<string, BoardElement>): Rect {
  if (el.kind === "stroke") return strokeBounds(el);
  if (isLinear(el)) {
    const [a, b] = linearEnds(el, all);
    return { x: Math.min(a.x, b.x) - 6, y: Math.min(a.y, b.y) - 6, w: Math.abs(b.x - a.x) + 12, h: Math.abs(b.y - a.y) + 12 };
  }
  const g = el.geometry;
  return { x: Math.min(g.x, g.x + g.w), y: Math.min(g.y, g.y + g.h), w: Math.abs(g.w), h: Math.abs(g.h) };
}

export function center(r: Rect) {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/** Point where the ray from the rect centre towards `toward` exits the rect. */
function edgePoint(r: Rect, toward: { x: number; y: number }, ellipse: boolean) {
  const c = center(r);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (!dx && !dy) return c;
  if (ellipse) {
    const a = r.w / 2, b = r.h / 2;
    const t = 1 / Math.sqrt((dx * dx) / (a * a) + (dy * dy) / (b * b));
    return { x: c.x + dx * t, y: c.y + dy * t };
  }
  const sx = (r.w / 2) / Math.abs(dx || 1e-9);
  const sy = (r.h / 2) / Math.abs(dy || 1e-9);
  const t = Math.min(sx, sy);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** Endpoints for lines/arrows/connectors, following bound shapes for connectors. */
export function linearEnds(o: ObjectEl, all?: Map<string, BoardElement>) {
  const g = o.geometry;
  let a = { x: g.x, y: g.y };
  let b = { x: g.x2 ?? g.x + g.w, y: g.y2 ?? g.y + g.h };
  if (o.type === "connector" && all) {
    const sa = g.startBinding ? all.get(g.startBinding) : undefined;
    const sb = g.endBinding ? all.get(g.endBinding) : undefined;
    const ra = sa && !sa.deletedAtMs ? bounds(sa) : null;
    const rb = sb && !sb.deletedAtMs ? bounds(sb) : null;
    const ca = ra ? center(ra) : a;
    const cb = rb ? center(rb) : b;
    if (ra) a = edgePoint(ra, cb, sa?.kind === "object" && sa.type === "ellipse");
    if (rb) b = edgePoint(rb, ca, sb?.kind === "object" && sb.type === "ellipse");
  }
  return [a, b] as const;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function hitTest(el: BoardElement, x: number, y: number, tol: number, all?: Map<string, BoardElement>): boolean {
  const b = bounds(el, all);
  if (x < b.x - tol || x > b.x + b.w + tol || y < b.y - tol || y > b.y + b.h + tol) return false;
  if (el.kind === "stroke") {
    const pts = el.points;
    const t = tol + el.width / 2;
    if (pts.length === 1) return Math.hypot(pts[0][0] - x, pts[0][1] - y) <= t;
    for (let i = 1; i < pts.length; i++) {
      if (distToSegment(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= t) return true;
    }
    return false;
  }
  if (isLinear(el)) {
    const [a, c] = linearEnds(el, all);
    return distToSegment(x, y, a.x, a.y, c.x, c.y) <= tol + el.style.strokeWidth;
  }
  if (el.type === "text" || el.type === "image" || el.style.fill) return true;
  // Outline-only shapes: hit near the border
  const inner = { x: b.x + tol, y: b.y + tol, w: b.w - tol * 2, h: b.h - tol * 2 };
  if (el.type === "ellipse") {
    const c = center(b);
    const n = ((x - c.x) / (b.w / 2)) ** 2 + ((y - c.y) / (b.h / 2)) ** 2;
    return Math.abs(Math.sqrt(n) - 1) * Math.min(b.w, b.h) / 2 <= tol + el.style.strokeWidth;
  }
  return !(x > inner.x && x < inner.x + inner.w && y > inner.y && y < inner.y + inner.h);
}

export function intersects(a: Rect, b: Rect) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function normalizeRect(x1: number, y1: number, x2: number, y2: number): Rect {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

export function translate(el: BoardElement, dx: number, dy: number): BoardElement {
  if (el.kind === "stroke") return { ...el, points: el.points.map(([x, y, p, t]) => [x + dx, y + dy, p, t]) };
  const g: Geometry = { ...el.geometry, x: el.geometry.x + dx, y: el.geometry.y + dy };
  if (g.x2 !== undefined) g.x2 += dx;
  if (g.y2 !== undefined) g.y2 += dy;
  return { ...el, geometry: g };
}

/** Find a closed shape at a point (for connector binding). */
export function shapeAt(els: BoardElement[], x: number, y: number) {
  for (let i = els.length - 1; i >= 0; i--) {
    const e = els[i];
    if (e.kind === "object" && (e.type === "rect" || e.type === "ellipse" || e.type === "text") && !e.deletedAtMs) {
      const b = bounds(e);
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return e;
    }
  }
  return null;
}
