"use client";

import { cn } from "cn";
import {
  ArrowUpRight,
  ChevronUp,
  Circle,
  Download,
  Eraser,
  FileDown,
  Grid3x3,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Maximize,
  Minus,
  MoreVertical,
  MousePointer2,
  PenLine,
  Plus,
  Pointer,
  Redo2,
  Spline,
  Square,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { bounds, hitTest, intersects, normalizeRect, shapeAt, translate } from "./geometry";
import { drawBackground, drawElements, drawSelection, measureText, renderPageToBlob } from "./render";
import {
  COLORS,
  HIGHLIGHT_COLORS,
  PAGE_H,
  PAGE_W,
  toOp,
  WIDTHS,
  type Background,
  type BoardElement,
  type BoardOp,
  type BoardPage,
  type Camera,
  type ObjectEl,
  type Point,
  type Rect,
  type StrokeEl,
  type Tool,
} from "./types";

export type BoardHandle = {
  addPageWithBackground: (assetId: string, opts: { title?: string; sourceSlideId?: string | null }) => void;
  snapshotPage: (pageId: string, reason: string) => Promise<void>;
  activePageId: () => string | null;
};

export type ReplayState = {
  atMs: number;
  activePageId: string | null;
  pages: BoardPage[];
  elements: BoardElement[];
} | null;

type Change = { before: BoardElement | null; after: BoardElement | null };
type Command = { changes: Change[]; clearPageId?: string };

const uuid = () => crypto.randomUUID();
const TOOL_KEYS: Record<string, Tool> = { k: "laser", p: "pen", h: "highlighter", e: "eraser", v: "select", t: "text", r: "rect", o: "ellipse", l: "line", a: "arrow", c: "connector" };

export const Whiteboard = forwardRef<
  BoardHandle,
  {
    readOnly?: boolean;
    clock: () => number;
    initialPages: BoardPage[];
    initialElements: BoardElement[];
    initialActivePageId: string | null;
    onOps: (ops: BoardOp[]) => void;
    onSnapshot?: (page: BoardPage, blob: Blob, elementCount: number, reason: string) => void;
    replay?: ReplayState;
    onExitReplay?: () => void;
    className?: string;
    maxPages?: number;
  }
>(function Whiteboard({ readOnly, clock, initialPages, initialElements, initialActivePageId, onOps, onSnapshot, replay, onExitReplay, className, maxPages = 30 }, ref) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const store = useRef({
    pages: [...initialPages].sort((a, b) => a.position - b.position),
    els: new Map(initialElements.map((e) => [e.id, e])),
  });
  const images = useRef(new Map<string, HTMLImageElement>());
  const cam = useRef<Camera>({ ox: 0, oy: 0, z: 1 });
  const fitted = useRef(false);
  const draft = useRef<BoardElement | null>(null);
  const marquee = useRef<Rect | null>(null);
  const dirtyPages = useRef(new Set<string>());
  const past = useRef<Command[]>([]);
  const future = useRef<Command[]>([]);
  const penSeen = useRef(false);
  const spaceHeld = useRef(false);
  const raf = useRef<number | null>(null);
  /** Laser pointer trail (screen-independent page coords) – ephemeral, never saved. */
  const laser = useRef<{ x: number; y: number; t: number }[]>([]);

  const [, setTick] = useState(0);
  const rerender = useCallback(() => setTick((t) => t + 1), []);
  const [activePageId, setActivePageId] = useState<string | null>(initialActivePageId ?? initialPages[0]?.id ?? null);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [hlColor, setHlColor] = useState(HIGHLIGHT_COLORS[0]);
  const [width, setWidth] = useState(WIDTHS[1]);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [zoomPct, setZoomPct] = useState(100);
  const [confirmClear, setConfirmClear] = useState(false);
  const [editor, setEditor] = useState<{ x: number; y: number; text: string; id?: string; fontSize: number } | null>(null);

  const activeRef = useRef(activePageId);
  activeRef.current = activePageId;
  const selRef = useRef(selection);
  selRef.current = selection;

  const viewing = replay ?? null;
  const isReadOnly = readOnly || !!viewing;

  /* -------------------------------- data access -------------------------------- */

  const pageEls = useCallback((pageId: string | null) => {
    if (viewing) return viewing.elements.filter((e) => e.pageId === pageId);
    const out: BoardElement[] = [];
    for (const e of store.current.els.values()) if (e.pageId === pageId) out.push(e);
    return out.sort((a, b) => (a.kind === "stroke" ? a.startedAtMs : a.createdAtMs) - (b.kind === "stroke" ? b.startedAtMs : b.createdAtMs));
  }, [viewing]);

  const pages = viewing ? viewing.pages : store.current.pages;
  const shownPageId = viewing ? viewing.activePageId ?? viewing.pages[0]?.id ?? null : activePageId;
  const shownPage = pages.find((p) => p.id === shownPageId) ?? pages[0] ?? null;

  const loadImage = useCallback((assetId: string | null) => {
    if (!assetId) return null;
    let img = images.current.get(assetId);
    if (!img) {
      img = new Image();
      img.decoding = "async";
      img.onload = () => schedule();
      img.src = `/api/media/${assetId}`;
      images.current.set(assetId, img);
    }
    return img;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* --------------------------------- rendering --------------------------------- */

  const draw = useCallback(() => {
    raf.current = null;
    const canvas = canvasRef.current;
    const box = containerRef.current;
    if (!canvas || !box) return;
    const dpr = window.devicePixelRatio || 1;
    const W = box.clientWidth, H = box.clientHeight;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
    }
    if (!fitted.current && W > 0) {
      fit();
      fitted.current = true;
    }
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const page = shownPage;
    if (!page) return;
    const { ox, oy, z } = cam.current;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(z, z);
    ctx.shadowColor = "rgba(15,23,42,0.12)";
    ctx.shadowBlur = 24 / z;
    ctx.shadowOffsetY = 4 / z;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    ctx.shadowColor = "transparent";
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, PAGE_W, PAGE_H);
    ctx.clip();
    drawBackground(ctx, page.background, loadImage(page.backgroundAssetId));
    const els = pageEls(page.id);
    const all = viewing ? new Map(viewing.elements.map((e) => [e.id, e])) : store.current.els;
    for (const e of els) if (e.kind === "object" && e.type === "image") loadImage(e.assetId);
    drawElements(ctx, draft.current ? [...els, draft.current] : els, all, images.current);
    ctx.restore();
    if (selRef.current.size && !viewing) {
      drawSelection(ctx, [...selRef.current].map((id) => all.get(id)).filter((e): e is BoardElement => !!e && e.deletedAtMs == null).map((e) => bounds(e, all)), z);
    }
    if (marquee.current) {
      const m = marquee.current;
      ctx.fillStyle = "rgba(99,102,241,0.08)";
      ctx.strokeStyle = "rgba(99,102,241,0.6)";
      ctx.lineWidth = 1 / z;
      ctx.fillRect(m.x, m.y, m.w, m.h);
      ctx.strokeRect(m.x, m.y, m.w, m.h);
    }
    const nowT = performance.now();
    laser.current = laser.current.filter((p) => nowT - p.t < 700);
    if (laser.current.length) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.shadowColor = "rgba(239,68,68,0.9)";
      ctx.shadowBlur = 14 / z;
      for (let i = 1; i < laser.current.length; i++) {
        const a = laser.current[i - 1], b = laser.current[i];
        const age = (nowT - b.t) / 700;
        ctx.strokeStyle = `rgba(239,68,68,${Math.max(0, 1 - age)})`;
        ctx.lineWidth = (6 * (1 - age) + 1.5) / z;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      const last = laser.current.at(-1)!;
      ctx.fillStyle = "#ef4444";
      ctx.beginPath();
      ctx.arc(last.x, last.y, 7 / z, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (raf.current == null) raf.current = requestAnimationFrame(() => draw());
    }
    ctx.restore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownPage, pageEls, viewing, loadImage]);

  const schedule = useCallback(() => {
    if (raf.current == null) raf.current = requestAnimationFrame(draw);
  }, [draw]);

  useEffect(() => {
    schedule();
  });

  const fit = useCallback(() => {
    const box = containerRef.current;
    if (!box) return;
    const W = box.clientWidth, H = box.clientHeight;
    const z = Math.max(0.1, Math.min((W - 40) / PAGE_W, (H - 96) / PAGE_H));
    cam.current = { z, ox: (W - PAGE_W * z) / 2, oy: Math.max(16, (H - 72 - PAGE_H * z) / 2) };
    setZoomPct(Math.round(z * 100));
    schedule();
  }, [schedule]);

  useEffect(() => {
    const box = containerRef.current;
    if (!box) return;
    const ro = new ResizeObserver(() => {
      fit();
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, [fit]);

  const zoomAt = useCallback((factor: number, sx?: number, sy?: number) => {
    const box = containerRef.current!;
    const c = cam.current;
    const px = sx ?? box.clientWidth / 2, py = sy ?? box.clientHeight / 2;
    const z = Math.max(0.15, Math.min(6, c.z * factor));
    const wx = (px - c.ox) / c.z, wy = (py - c.oy) / c.z;
    cam.current = { z, ox: px - wx * z, oy: py - wy * z };
    setZoomPct(Math.round(z * 100));
    schedule();
  }, [schedule]);

  /* ------------------------------- mutations ------------------------------- */

  const markDirty = (pageId: string) => dirtyPages.current.add(pageId);

  const apply = useCallback((els: BoardElement[]) => {
    for (const e of els) {
      store.current.els.set(e.id, e);
      markDirty(e.pageId);
    }
    onOps(els.map(toOp));
    schedule();
  }, [onOps, schedule]);

  const commit = useCallback((changes: Change[]) => {
    if (!changes.length) return;
    past.current.push({ changes });
    if (past.current.length > 200) past.current.shift();
    future.current = [];
    apply(changes.map((c) => c.after!).filter(Boolean));
    rerender();
  }, [apply, rerender]);

  const bump = (e: BoardElement, patch: Partial<BoardElement>): BoardElement => {
    const current = store.current.els.get(e.id) ?? e;
    return { ...current, ...patch, version: current.version + 1 } as BoardElement;
  };

  const undo = useCallback(() => {
    const cmd = past.current.pop();
    if (!cmd) return;
    const now = clock();
    const els = cmd.changes.map((c) =>
      c.before
        ? bump(c.before, { ...c.before, deletedAtMs: c.before.deletedAtMs })
        : bump(c.after!, { deletedAtMs: now }),
    );
    apply(els);
    future.current.push(cmd);
    setSelection(new Set());
    rerender();
  }, [apply, clock, rerender]);

  const redo = useCallback(() => {
    const cmd = future.current.pop();
    if (!cmd) return;
    const now = clock();
    const els = cmd.changes.map((c) => (c.after ? bump(c.after, { ...c.after, deletedAtMs: c.after.deletedAtMs }) : bump(c.before!, { deletedAtMs: now })));
    apply(els);
    past.current.push(cmd);
    rerender();
  }, [apply, clock, rerender]);

  const deleteSelection = useCallback(() => {
    const now = clock();
    const changes: Change[] = [...selRef.current]
      .map((id) => store.current.els.get(id))
      .filter((e): e is BoardElement => !!e && e.deletedAtMs == null)
      .map((e) => ({ before: e, after: bump(e, { deletedAtMs: now }) }));
    commit(changes);
    setSelection(new Set());
  }, [clock, commit]);

  const clearPage = useCallback(() => {
    const pageId = activeRef.current;
    if (!pageId) return;
    const now = clock();
    const live = pageEls(pageId).filter((e) => e.deletedAtMs == null);
    const changes = live.map((e) => ({ before: e, after: { ...e, deletedAtMs: now, version: e.version + 1 } as BoardElement }));
    for (const c of changes) store.current.els.set(c.after.id, c.after);
    past.current.push({ changes, clearPageId: pageId });
    future.current = [];
    onOps([{ op: "page.clear", opId: uuid(), pageId, atMs: now }]);
    markDirty(pageId);
    setSelection(new Set());
    rerender();
  }, [clock, onOps, pageEls, rerender]);

  /* --------------------------------- pages --------------------------------- */

  const switchPage = useCallback((pageId: string) => {
    if (pageId === activeRef.current) return;
    const leaving = activeRef.current;
    setActivePageId(pageId);
    setSelection(new Set());
    if (!isReadOnly) {
      onOps([{ op: "page.activate", opId: uuid(), pageId, atMs: clock() }]);
      if (leaving && dirtyPages.current.has(leaving)) void snapshotPage(leaving, "page_switch");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock, isReadOnly, onOps]);

  const addPage = useCallback((opts: { background?: Background; backgroundAssetId?: string | null; title?: string; sourceSlideId?: string | null } = {}) => {
    if (store.current.pages.length >= maxPages) {
      toast.error(`A lecture can have up to ${maxPages} board pages.`);
      return;
    }
    const position = Math.max(-1, ...store.current.pages.map((p) => p.position)) + 1;
    const current = store.current.pages.find((p) => p.id === activeRef.current);
    const page: BoardPage = {
      id: uuid(),
      position,
      title: opts.title ?? `Page ${position + 1}`,
      background: opts.background ?? current?.background ?? "plain",
      backgroundAssetId: opts.backgroundAssetId ?? null,
      sourceSlideId: opts.sourceSlideId ?? null,
      createdAtMs: clock(),
    };
    store.current.pages = [...store.current.pages, page];
    onOps([{ op: "page.upsert", opId: uuid(), page }]);
    switchPage(page.id);
    rerender();
  }, [clock, maxPages, onOps, rerender, switchPage]);

  const renamePage = useCallback((pageId: string, title: string) => {
    const page = store.current.pages.find((p) => p.id === pageId);
    if (!page || !title.trim()) return;
    const next = { ...page, title: title.trim().slice(0, 120) };
    store.current.pages = store.current.pages.map((p) => (p.id === pageId ? next : p));
    onOps([{ op: "page.upsert", opId: uuid(), page: next }]);
    rerender();
  }, [onOps, rerender]);

  const deletePage = useCallback((pageId: string) => {
    const list = store.current.pages;
    if (list.length <= 1) {
      toast.error("A lecture needs at least one board page.");
      return;
    }
    const idx = list.findIndex((p) => p.id === pageId);
    const page = list[idx];
    if (!page) return;
    const neighbour = list[idx + 1] ?? list[idx - 1];
    switchPage(neighbour.id);
    store.current.pages = list.filter((p) => p.id !== pageId);
    // Soft delete on the session clock: the page still appears when replaying earlier moments.
    onOps([{ op: "page.upsert", opId: uuid(), page: { ...page, deletedAtMs: clock() } }]);
    rerender();
  }, [clock, onOps, rerender, switchPage]);

  const setBackground = useCallback((bg: Background) => {
    const page = store.current.pages.find((p) => p.id === activeRef.current);
    if (!page) return;
    const next = { ...page, background: bg };
    store.current.pages = store.current.pages.map((p) => (p.id === page.id ? next : p));
    onOps([{ op: "page.upsert", opId: uuid(), page: next }]);
    markDirty(page.id);
    rerender();
  }, [onOps, rerender]);

  const snapshotPage = useCallback(async (pageId: string, reason: string) => {
    const page = store.current.pages.find((p) => p.id === pageId);
    if (!page || !onSnapshot) return;
    const els = pageEls(pageId).filter((e) => e.deletedAtMs == null);
    try {
      const blob = await renderPageToBlob(page.background, els, store.current.els, images.current, loadImage(page.backgroundAssetId));
      dirtyPages.current.delete(pageId);
      onSnapshot(page, blob, els.length, reason);
    } catch {
      /* tainted canvas or render failure – skip this snapshot */
    }
  }, [loadImage, onSnapshot, pageEls]);

  useImperativeHandle(ref, () => ({
    addPageWithBackground: (assetId, opts) => addPage({ backgroundAssetId: assetId, background: "plain", title: opts.title, sourceSlideId: opts.sourceSlideId }),
    snapshotPage,
    activePageId: () => activeRef.current,
  }), [addPage, snapshotPage]);

  // Periodic snapshots of changed pages.
  useEffect(() => {
    if (isReadOnly) return;
    const t = setInterval(() => {
      for (const id of [...dirtyPages.current]) void snapshotPage(id, "periodic");
    }, 45_000);
    return () => clearInterval(t);
  }, [isReadOnly, snapshotPage]);

  /* ------------------------------ pointer input ------------------------------ */

  const pointers = useRef(new Map<number, { x: number; y: number; type: string }>());
  const gesture = useRef<
    | { kind: "draw" }
    | { kind: "laser" }
    | { kind: "erase"; changes: Map<string, Change> }
    | { kind: "pan"; sx: number; sy: number; cam: Camera }
    | { kind: "pinch"; dist: number; cx: number; cy: number; cam: Camera }
    | { kind: "move"; sx: number; sy: number; originals: BoardElement[]; moved: boolean }
    | { kind: "marquee"; sx: number; sy: number }
    | { kind: "shape"; sx: number; sy: number }
    | null
  >(null);

  const toWorld = (clientX: number, clientY: number) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const c = cam.current;
    return { x: (clientX - r.left - c.ox) / c.z, y: (clientY - r.top - c.oy) / c.z, sx: clientX - r.left, sy: clientY - r.top };
  };

  const pressureOf = (e: PointerEvent | React.PointerEvent) => (e.pointerType === "pen" ? Math.max(0.05, e.pressure || 0.5) : 0.5);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (editor) return;
    const canvas = canvasRef.current!;
    canvas.setPointerCapture(e.pointerId);
    if (e.pointerType === "pen") penSeen.current = true;
    const w = toWorld(e.clientX, e.clientY);
    pointers.current.set(e.pointerId, { x: w.sx, y: w.sy, type: e.pointerType });

    if (pointers.current.size === 2) {
      // Two-finger pinch/pan; cancel any draft from the first finger.
      draft.current = null;
      const [a, b] = [...pointers.current.values()];
      gesture.current = { kind: "pinch", dist: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, cam: { ...cam.current } };
      return;
    }

    const palmRejected = e.pointerType === "touch" && penSeen.current;
    const effective: Tool = isReadOnly || palmRejected || spaceHeld.current || e.button === 1 ? "pan" : tool;
    if (!activeRef.current && effective !== "pan") return;
    const now = clock();

    switch (effective) {
      case "laser":
        gesture.current = { kind: "laser" };
        laser.current.push({ x: w.x, y: w.y, t: performance.now() });
        break;
      case "pan":
        gesture.current = { kind: "pan", sx: e.clientX, sy: e.clientY, cam: { ...cam.current } };
        break;
      case "pen":
      case "highlighter": {
        const hl = effective === "highlighter";
        draft.current = {
          kind: "stroke",
          id: uuid(),
          pageId: activeRef.current!,
          tool: effective,
          color: hl ? hlColor : color,
          width: hl ? Math.max(4, width) : width,
          opacity: 1,
          points: [[w.x, w.y, pressureOf(e), now]],
          inputType: (["pen", "touch", "mouse"].includes(e.pointerType) ? e.pointerType : "mouse") as StrokeEl["inputType"],
          startedAtMs: now,
          endedAtMs: now,
          deletedAtMs: null,
          version: 1,
        };
        gesture.current = { kind: "draw" };
        break;
      }
      case "eraser":
        gesture.current = { kind: "erase", changes: new Map() };
        eraseAt(w.x, w.y);
        break;
      case "select": {
        const els = pageEls(activeRef.current).filter((x) => x.deletedAtMs == null);
        const hit = [...els].reverse().find((x) => hitTest(x, w.x, w.y, 8 / cam.current.z, store.current.els));
        if (hit) {
          const next = e.shiftKey ? new Set([...selRef.current, hit.id]) : selRef.current.has(hit.id) ? selRef.current : new Set([hit.id]);
          setSelection(next);
          selRef.current = next;
          gesture.current = { kind: "move", sx: w.x, sy: w.y, originals: [...next].map((id) => store.current.els.get(id)!).filter(Boolean), moved: false };
        } else {
          if (!e.shiftKey) setSelection(new Set());
          gesture.current = { kind: "marquee", sx: w.x, sy: w.y };
        }
        break;
      }
      case "text":
        e.preventDefault();
        setEditor({ x: w.x, y: w.y, text: "", fontSize: 18 + width * 3 });
        break;
      default: {
        const type = effective as ObjectEl["type"];
        const bind = type === "connector" ? shapeAt(pageEls(activeRef.current), w.x, w.y) : null;
        draft.current = {
          kind: "object",
          id: uuid(),
          pageId: activeRef.current!,
          type,
          geometry: { x: w.x, y: w.y, w: 0, h: 0, ...(type === "line" || type === "arrow" || type === "connector" ? { x2: w.x, y2: w.y, startBinding: bind?.id ?? null, endBinding: null } : {}) },
          style: { stroke: color, strokeWidth: Math.max(2, width * 0.75), fill: null },
          text: null,
          assetId: null,
          createdAtMs: now,
          modifiedAtMs: now,
          deletedAtMs: null,
          version: 1,
        };
        gesture.current = { kind: "shape", sx: w.x, sy: w.y };
      }
    }
    schedule();
  };

  const eraseAt = (x: number, y: number) => {
    const g = gesture.current;
    if (g?.kind !== "erase" || !activeRef.current) return;
    const tol = 10 / cam.current.z;
    const now = clock();
    const hits: BoardElement[] = [];
    for (const el of pageEls(activeRef.current)) {
      if (el.deletedAtMs != null || g.changes.has(el.id)) continue;
      if (hitTest(el, x, y, tol, store.current.els)) {
        const after = { ...el, deletedAtMs: now, version: el.version + 1 } as BoardElement;
        g.changes.set(el.id, { before: el, after });
        hits.push(after);
      }
    }
    if (hits.length) apply(hits);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    const w = toWorld(e.clientX, e.clientY);
    p.x = w.sx;
    p.y = w.sy;
    const g = gesture.current;
    if (!g) return;

    if (g.kind === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      const z = Math.max(0.15, Math.min(6, g.cam.z * (dist / (g.dist || 1))));
      const wx = (g.cx - g.cam.ox) / g.cam.z, wy = (g.cy - g.cam.oy) / g.cam.z;
      cam.current = { z, ox: cx - wx * z, oy: cy - wy * z };
      setZoomPct(Math.round(z * 100));
    } else if (g.kind === "pan") {
      cam.current = { ...g.cam, ox: g.cam.ox + e.clientX - g.sx, oy: g.cam.oy + e.clientY - g.sy };
    } else if (g.kind === "draw" && draft.current?.kind === "stroke") {
      const events = typeof e.nativeEvent.getCoalescedEvents === "function" ? e.nativeEvent.getCoalescedEvents() : [e.nativeEvent];
      const pts: Point[] = draft.current.points;
      for (const ce of events.length ? events : [e.nativeEvent]) {
        const cw = toWorld(ce.clientX, ce.clientY);
        const last = pts[pts.length - 1];
        if (Math.hypot(cw.x - last[0], cw.y - last[1]) < 0.6) continue;
        pts.push([Math.round(cw.x * 10) / 10, Math.round(cw.y * 10) / 10, pressureOf(ce), clock()]);
      }
      // New object identity so the path cache refreshes.
      draft.current = { ...draft.current, points: pts.length > 8000 ? pts.slice(0, 8000) : [...pts] };
    } else if (g.kind === "laser") {
      laser.current.push({ x: w.x, y: w.y, t: performance.now() });
    } else if (g.kind === "erase") {
      eraseAt(w.x, w.y);
    } else if (g.kind === "move") {
      const dx = w.x - g.sx, dy = w.y - g.sy;
      if (Math.abs(dx) + Math.abs(dy) > 0.5) g.moved = true;
      for (const o of g.originals) store.current.els.set(o.id, translate(o, dx, dy));
    } else if (g.kind === "marquee") {
      marquee.current = normalizeRect(g.sx, g.sy, w.x, w.y);
    } else if (g.kind === "shape" && draft.current?.kind === "object") {
      const d = draft.current;
      const geo = { ...d.geometry };
      if (d.type === "line" || d.type === "arrow" || d.type === "connector") {
        let ex = w.x, ey = w.y;
        if (e.shiftKey) {
          const ang = Math.round(Math.atan2(ey - g.sy, ex - g.sx) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(ex - g.sx, ey - g.sy);
          ex = g.sx + Math.cos(ang) * len;
          ey = g.sy + Math.sin(ang) * len;
        }
        geo.x2 = ex;
        geo.y2 = ey;
        geo.w = ex - g.sx;
        geo.h = ey - g.sy;
      } else {
        let wv = w.x - g.sx, hv = w.y - g.sy;
        if (e.shiftKey) {
          const s = Math.max(Math.abs(wv), Math.abs(hv));
          wv = Math.sign(wv || 1) * s;
          hv = Math.sign(hv || 1) * s;
        }
        geo.w = wv;
        geo.h = hv;
      }
      draft.current = { ...d, geometry: geo };
    }
    schedule();
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.kind === "pinch") {
      if (pointers.current.size === 0) gesture.current = null;
      return;
    }
    gesture.current = null;
    const now = clock();
    if (g?.kind === "draw" && draft.current?.kind === "stroke") {
      const s = { ...draft.current, endedAtMs: now };
      draft.current = null;
      commit([{ before: null, after: s }]);
    } else if (g?.kind === "erase") {
      if (g.changes.size) {
        past.current.push({ changes: [...g.changes.values()] });
        future.current = [];
        rerender();
      }
    } else if (g?.kind === "move") {
      if (g.moved) {
        const changes = g.originals.map((o) => ({ before: o, after: { ...store.current.els.get(o.id)!, version: o.version + 1, ...(o.kind === "object" ? { modifiedAtMs: now } : {}) } as BoardElement }));
        commit(changes);
      }
    } else if (g?.kind === "marquee" && marquee.current) {
      const m = marquee.current;
      marquee.current = null;
      const ids = pageEls(activeRef.current).filter((x) => x.deletedAtMs == null && intersects(bounds(x, store.current.els), m)).map((x) => x.id);
      setSelection(new Set(e.shiftKey ? [...selRef.current, ...ids] : ids));
    } else if (g?.kind === "shape" && draft.current?.kind === "object") {
      const d = draft.current;
      draft.current = null;
      const tiny = Math.abs(d.geometry.w) < 4 && Math.abs(d.geometry.h) < 4;
      if (!tiny) {
        let geo = { ...d.geometry };
        if (d.type === "rect" || d.type === "ellipse") {
          const r = normalizeRect(geo.x, geo.y, geo.x + geo.w, geo.y + geo.h);
          geo = { ...geo, ...r };
        }
        if (d.type === "connector") {
          const end = shapeAt(pageEls(activeRef.current), geo.x2 ?? 0, geo.y2 ?? 0);
          geo.endBinding = end && end.id !== geo.startBinding ? end.id : null;
        }
        commit([{ before: null, after: { ...d, geometry: geo, modifiedAtMs: now } }]);
      }
    }
    schedule();
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (isReadOnly || tool !== "select") return;
    const w = toWorld(e.clientX, e.clientY);
    const hit = [...pageEls(activeRef.current)].reverse().find((x) => x.kind === "object" && x.type === "text" && x.deletedAtMs == null && hitTest(x, w.x, w.y, 6, store.current.els));
    if (hit && hit.kind === "object") setEditor({ x: hit.geometry.x, y: hit.geometry.y, text: hit.text ?? "", id: hit.id, fontSize: hit.style.fontSize ?? 28 });
  };

  const commitText = () => {
    if (!editor) return;
    const text = editor.text.replace(/\s+$/, "");
    const ctx = canvasRef.current!.getContext("2d")!;
    const size = measureText(ctx, text, editor.fontSize);
    const now = clock();
    if (editor.id) {
      const prev = store.current.els.get(editor.id);
      if (prev && prev.kind === "object") {
        const after: ObjectEl = text
          ? { ...prev, text, geometry: { ...prev.geometry, w: size.w, h: size.h }, modifiedAtMs: now, version: prev.version + 1 }
          : { ...prev, deletedAtMs: now, version: prev.version + 1 };
        if (text !== prev.text) commit([{ before: prev, after }]);
      }
    } else if (text && activeRef.current) {
      commit([
        {
          before: null,
          after: {
            kind: "object",
            id: uuid(),
            pageId: activeRef.current,
            type: "text",
            geometry: { x: editor.x, y: editor.y, w: size.w, h: size.h },
            style: { stroke: color === "#ffffff" ? "#111827" : color, strokeWidth: 1, fontSize: editor.fontSize },
            text,
            assetId: null,
            createdAtMs: now,
            modifiedAtMs: now,
            deletedAtMs: null,
            version: 1,
          },
        },
      ]);
    }
    setEditor(null);
  };

  const onWheel = (e: React.WheelEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      zoomAt(Math.exp(-e.deltaY * 0.0025), e.clientX - r.left, e.clientY - r.top);
    } else {
      cam.current = { ...cam.current, ox: cam.current.ox - e.deltaX, oy: cam.current.oy - e.deltaY };
      schedule();
    }
  };

  /* ------------------------------- keyboard ------------------------------- */

  useEffect(() => {
    const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target) || editor) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === " ") { spaceHeld.current = true; return; }
      if (viewing && e.key === "Escape") { onExitReplay?.(); return; }
      if (isReadOnly) return;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      if (mod) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selRef.current.size) { e.preventDefault(); deleteSelection(); return; }
      if (e.key === "Escape") { setSelection(new Set()); return; }
      if (e.key === "+" || e.key === "=") { zoomAt(1.2); return; }
      if (e.key === "-") { zoomAt(1 / 1.2); return; }
      if (e.key === "0") { fit(); return; }
      if (e.key === "]" || e.key === "[") {
        const list = store.current.pages;
        const i = list.findIndex((p) => p.id === activeRef.current);
        const next = list[i + (e.key === "]" ? 1 : -1)];
        if (next) switchPage(next.id);
        return;
      }
      const t = TOOL_KEYS[e.key.toLowerCase()];
      if (t) setTool(t);
    };
    const up = (e: KeyboardEvent) => { if (e.key === " ") spaceHeld.current = false; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [deleteSelection, editor, fit, isReadOnly, onExitReplay, redo, switchPage, undo, viewing, zoomAt]);

  /* -------------------------------- export -------------------------------- */

  const exportPng = async () => {
    if (!shownPage) return;
    const all = viewing ? new Map(viewing.elements.map((x) => [x.id, x])) : store.current.els;
    const blob = await renderPageToBlob(shownPage.background, pageEls(shownPage.id), all, images.current, loadImage(shownPage.backgroundAssetId), 2);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${shownPage.title ?? "board"}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  const exportPdf = async () => {
    const { jsPDF } = await import("jspdf");
    const pdf = new jsPDF({ orientation: "landscape", unit: "px", format: [PAGE_W, PAGE_H], hotfixes: ["px_scaling"] });
    const all = viewing ? new Map(viewing.elements.map((x) => [x.id, x])) : store.current.els;
    for (const [i, page] of pages.entries()) {
      const blob = await renderPageToBlob(page.background, pageEls(page.id), all, images.current, loadImage(page.backgroundAssetId), 1.5);
      const dataUrl = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(blob); });
      if (i > 0) pdf.addPage([PAGE_W, PAGE_H], "landscape");
      pdf.addImage(dataUrl, "PNG", 0, 0, PAGE_W, PAGE_H);
    }
    pdf.save("board.pdf");
    toast.success(`Exported ${pages.length} page${pages.length === 1 ? "" : "s"} to PDF`);
  };

  /* ---------------------------------- UI ---------------------------------- */

  const c = cam.current;
  const editorStyle = editor
    ? { left: editor.x * c.z + c.ox, top: editor.y * c.z + c.oy, fontSize: editor.fontSize * c.z, color: color === "#ffffff" ? "#111827" : color }
    : undefined;
  const cursor = isReadOnly ? "grab" : tool === "laser" ? "none" : tool === "pan" ? "grab" : tool === "select" ? "default" : tool === "text" ? "text" : tool === "eraser" ? "cell" : "crosshair";

  return (
    <div ref={containerRef} className={cn("relative h-full w-full touch-none overflow-hidden bg-surface select-none", className)}>
      <canvas
        ref={canvasRef}
        className="absolute inset-0"
        style={{ cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        onWheel={onWheel}
        onContextMenu={(e) => e.preventDefault()}
        aria-label="Smart board canvas"
        role="img"
      />

      {editor && (
        <textarea
          autoFocus
          value={editor.text}
          onChange={(e) => setEditor({ ...editor, text: e.target.value })}
          onBlur={commitText}
          onKeyDown={(e) => {
            if (e.key === "Escape") setEditor(null);
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) commitText();
          }}
          placeholder="Type…  (Ctrl+Enter to finish)"
          className="absolute z-20 min-w-40 resize border border-dashed border-primary/60 bg-white/90 p-1 leading-[1.25] outline-none"
          style={{ ...editorStyle, fontFamily: "ui-sans-serif, system-ui, sans-serif" }}
        />
      )}

      {viewing && (
        <div className="absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-full border bg-card/95 px-4 py-1.5 text-sm shadow-lg backdrop-blur">
          <span className="size-2 rounded-full bg-info" />
          Viewing board at <span className="font-mono tabular-nums">{fmt(viewing.atMs)}</span>
          <Button size="xs" onClick={onExitReplay}>Back to live</Button>
        </div>
      )}

      {/* Top-right: view controls */}
      <div className="absolute top-3 right-3 z-10 flex items-center gap-1 rounded-xl border bg-card/95 p-1 shadow-sm backdrop-blur">
        <IconBtn label="Zoom out (−)" onClick={() => zoomAt(1 / 1.2)}><ZoomOut /></IconBtn>
        <button className="w-12 text-center text-xs tabular-nums text-muted-foreground hover:text-foreground" onClick={fit} title="Fit to screen (0)">{zoomPct}%</button>
        <IconBtn label="Zoom in (+)" onClick={() => zoomAt(1.2)}><ZoomIn /></IconBtn>
        <IconBtn label="Fit to screen (0)" onClick={fit}><Maximize /></IconBtn>
        <span className="mx-0.5 h-5 w-px bg-border" />
        {!isReadOnly && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Page background" />}>
              <Grid3x3 />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuRadioGroup value={shownPage?.background ?? "plain"} onValueChange={(v) => setBackground(v as Background)}>
                {(["plain", "grid", "dots", "lines"] as const).map((b) => (
                  <DropdownMenuRadioItem key={b} value={b} className="capitalize">{b === "lines" ? "Ruled" : b}</DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Export" />}>
            <Download />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={exportPng}><ImageIcon /> This page as PNG</DropdownMenuItem>
            <DropdownMenuItem onClick={exportPdf}><FileDown /> All pages as PDF</DropdownMenuItem>
            {!isReadOnly && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => setConfirmClear(true)}><Trash2 /> Clear this page…</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Bottom: tools */}
      {!isReadOnly && (
        <div className="absolute bottom-3 left-1/2 z-10 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-2xl border bg-card/95 p-1.5 shadow-lg backdrop-blur">
          <ToolBtn t="select" cur={tool} set={setTool} label="Select & move (V)"><MousePointer2 /></ToolBtn>
          <ToolBtn t="pan" cur={tool} set={setTool} label="Pan (Space)"><Hand /></ToolBtn>
          <span className="mx-0.5 h-6 w-px bg-border" />
          <ToolBtn t="laser" cur={tool} set={setTool} label="Laser pointer (K)"><Pointer /></ToolBtn>
          <ToolBtn t="pen" cur={tool} set={setTool} label="Pen (P)"><PenLine /></ToolBtn>
          <ToolBtn t="highlighter" cur={tool} set={setTool} label="Highlighter (H)"><Highlighter /></ToolBtn>
          <ToolBtn t="eraser" cur={tool} set={setTool} label="Eraser (E)"><Eraser /></ToolBtn>
          <ToolBtn t="text" cur={tool} set={setTool} label="Text (T)"><Type /></ToolBtn>
          <span className="mx-0.5 h-6 w-px bg-border" />
          <ShapesPicker tool={tool} setTool={setTool} />
          <span className="mx-0.5 h-6 w-px bg-border" />
          {/* Quick colours + a style popover keep the toolbar on one line on laptops and boards. */}
          <div className="flex items-center gap-1 px-1">
            {(tool === "highlighter" ? HIGHLIGHT_COLORS : COLORS).slice(0, 4).map((col) => {
              const cur = tool === "highlighter" ? hlColor : color;
              return (
                <button
                  key={col}
                  aria-label={`Colour ${col}`}
                  onClick={() => (tool === "highlighter" ? setHlColor(col) : setColor(col))}
                  className={cn("size-6 rounded-full border border-black/10 transition-transform hover:scale-110", cur === col && "ring-2 ring-primary ring-offset-2 ring-offset-card")}
                  style={{ background: col }}
                />
              );
            })}
            <Popover>
              <PopoverTrigger render={<button aria-label="More colours and thickness" title="More colours and thickness" className="flex h-8 items-center gap-1.5 rounded-lg px-1.5 hover:bg-muted" />}>
                <span className="size-5 rounded-full border border-black/10" style={{ background: tool === "highlighter" ? hlColor : color }} />
                <span className="rounded-full bg-foreground" style={{ width: Math.min(14, width + 2), height: Math.min(14, width + 2) }} />
              </PopoverTrigger>
              <PopoverContent side="top" className="w-60 p-3">
                <p className="mb-2 text-xs font-medium text-muted-foreground">Colour</p>
                <div className="flex flex-wrap gap-2">
                  {(tool === "highlighter" ? HIGHLIGHT_COLORS : COLORS).map((col) => {
                    const cur = tool === "highlighter" ? hlColor : color;
                    return (
                      <button
                        key={col}
                        aria-label={`Colour ${col}`}
                        onClick={() => (tool === "highlighter" ? setHlColor(col) : setColor(col))}
                        className={cn("size-7 rounded-full border border-black/10", cur === col && "ring-2 ring-primary ring-offset-2 ring-offset-popover")}
                        style={{ background: col }}
                      />
                    );
                  })}
                </div>
                <p className="mt-3 mb-2 text-xs font-medium text-muted-foreground">Thickness</p>
                <div className="flex gap-1">
                  {WIDTHS.map((w) => (
                    <button key={w} aria-label={`Thickness ${w}`} onClick={() => setWidth(w)} className={cn("flex size-9 items-center justify-center rounded-lg hover:bg-muted", width === w && "bg-accent")}>
                      <span className="rounded-full bg-foreground" style={{ width: Math.min(18, w + 2), height: Math.min(18, w + 2) }} />
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          </div>
          <span className="mx-0.5 h-6 w-px bg-border" />
          <IconBtn label="Undo (Ctrl+Z)" onClick={undo} disabled={!past.current.length}><Undo2 /></IconBtn>
          <IconBtn label="Redo (Ctrl+Y)" onClick={redo} disabled={!future.current.length}><Redo2 /></IconBtn>
        </div>
      )}

      {/* Bottom-left: pages */}
      <div className="absolute bottom-3 left-3 z-10 hidden items-center gap-1 rounded-xl border bg-card/95 p-1 shadow-sm backdrop-blur 2xl:flex">
        <PagePills pages={pages} active={shownPageId} onSelect={viewing ? undefined : switchPage} onAdd={isReadOnly ? undefined : () => addPage()} onRename={isReadOnly ? undefined : renamePage} onDelete={isReadOnly ? undefined : deletePage} max={maxPages} />
      </div>
      <div className="absolute top-3 left-3 z-10 flex items-center gap-1 rounded-xl border bg-card/95 p-1 shadow-sm backdrop-blur 2xl:hidden">
        <PagePills pages={pages} active={shownPageId} onSelect={viewing ? undefined : switchPage} onAdd={isReadOnly ? undefined : () => addPage()} onRename={isReadOnly ? undefined : renamePage} onDelete={isReadOnly ? undefined : deletePage} max={maxPages} />
      </div>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear this page?</AlertDialogTitle>
            <AlertDialogDescription>Everything on “{shownPage?.title}” will be removed from the board. You can undo this, and the original strokes stay in the lecture timeline.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { clearPage(); setConfirmClear(false); }}>Clear page</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
});

function fmt(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function PagePills({
  pages,
  active,
  onSelect,
  onAdd,
  onRename,
  onDelete,
  max,
}: {
  pages: BoardPage[];
  active: string | null;
  onSelect?: (id: string) => void;
  onAdd?: () => void;
  onRename?: (id: string, title: string) => void;
  onDelete?: (id: string) => void;
  max?: number;
}) {
  const current = pages.find((p) => p.id === active);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <>
      <div className="flex max-w-[50vw] items-center gap-1 overflow-x-auto">
        {pages.map((p, i) => (
          <button
            key={p.id}
            disabled={!onSelect}
            onClick={() => onSelect?.(p.id)}
            title={p.title ?? `Page ${i + 1}`}
            className={cn("flex h-7 min-w-7 items-center justify-center rounded-lg px-2 text-xs tabular-nums transition-colors", p.id === active ? "bg-primary text-primary-foreground" : "hover:bg-muted", p.backgroundAssetId && "italic")}
          >
            {i + 1}
          </button>
        ))}
      </div>
      {onAdd && (
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="icon-sm" onClick={onAdd} aria-label="Add page" disabled={!!max && pages.length >= max} />}><Plus /></TooltipTrigger>
          <TooltipContent>{max && pages.length >= max ? `Limit of ${max} pages reached` : "New page"}</TooltipContent>
        </Tooltip>
      )}
      {current && (onRename || onDelete) && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Page options" />}>
            <MoreVertical />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-44">
            {onRename && <DropdownMenuItem onClick={() => { setTitle(current.title ?? ""); setRenaming(true); }}><PenLine /> Rename page</DropdownMenuItem>}
            {onDelete && <DropdownMenuItem variant="destructive" disabled={pages.length <= 1} onClick={() => setConfirmDelete(true)}><Trash2 /> Delete page</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {renaming && current && (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            onRename?.(current.id, title);
            setRenaming(false);
          }}
        >
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => setRenaming(false)} className="h-7 w-36 rounded-md border bg-background px-2 text-xs outline-none focus:border-ring" aria-label="Page title" />
        </form>
      )}
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{current?.title ?? "this page"}”?</AlertDialogTitle>
            <AlertDialogDescription>The page is removed from the board. It stays in the lecture timeline for replay.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { if (current) onDelete?.(current.id); setConfirmDelete(false); }}>Delete page</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const SHAPES: { t: Tool; label: string; icon: typeof Square }[] = [
  { t: "line", label: "Line (L)", icon: Minus },
  { t: "arrow", label: "Arrow (A)", icon: ArrowUpRight },
  { t: "rect", label: "Rectangle (R)", icon: Square },
  { t: "ellipse", label: "Ellipse (O)", icon: Circle },
  { t: "connector", label: "Connector – links shapes (C)", icon: Spline },
];

/** One toolbar slot for all shape tools; shows the last-used shape. */
function ShapesPicker({ tool, setTool }: { tool: Tool; setTool: (t: Tool) => void }) {
  const [last, setLast] = useState<Tool>("rect");
  const active = SHAPES.find((s) => s.t === tool);
  const shown = active ?? SHAPES.find((s) => s.t === last)!;
  const Icon = shown.icon;
  return (
    <div className="flex items-center">
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              aria-label={shown.label}
              aria-pressed={!!active}
              onClick={() => setTool(shown.t)}
              className={cn("flex size-9 items-center justify-center rounded-l-xl transition-colors [&_svg]:size-[18px]", active ? "bg-primary text-primary-foreground" : "text-foreground/80 hover:bg-muted")}
            />
          }
        >
          <Icon />
        </TooltipTrigger>
        <TooltipContent>{shown.label}</TooltipContent>
      </Tooltip>
      <Popover>
        <PopoverTrigger render={<button aria-label="Choose shape" className={cn("flex h-9 w-4 items-center justify-center rounded-r-xl text-muted-foreground hover:bg-muted", active && "bg-primary/85 text-primary-foreground")} />}>
          <ChevronUp className="size-3" />
        </PopoverTrigger>
        <PopoverContent side="top" className="w-auto p-1.5">
          <div className="flex gap-1">
            {SHAPES.map((s) => (
              <button
                key={s.t}
                aria-label={s.label}
                title={s.label}
                onClick={() => { setLast(s.t); setTool(s.t); }}
                className={cn("flex size-9 items-center justify-center rounded-lg [&_svg]:size-[18px]", tool === s.t ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
              >
                <s.icon />
              </button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function ToolBtn({ t, cur, set, label, children }: { t: Tool; cur: Tool; set: (t: Tool) => void; label: string; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            aria-label={label}
            aria-pressed={cur === t}
            onClick={() => set(t)}
            className={cn("flex size-9 items-center justify-center rounded-xl transition-colors [&_svg]:size-[18px]", cur === t ? "bg-primary text-primary-foreground" : "text-foreground/80 hover:bg-muted")}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" onClick={onClick} disabled={disabled} aria-label={label} />}>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
