import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { hitTest, linearEnds } from "@/components/lecture/whiteboard/geometry";
import type { BoardElement, ObjectEl, StrokeEl } from "@/components/lecture/whiteboard/types";
import { hashPassword, passwordPolicy, verifyPassword } from "@/lib/auth/password";
import { homeFor } from "@/lib/permissions";
import { extractPptx } from "@/lib/slides/extract";
import { boardOpsSchema, transitionSchema } from "@/lib/validation/lecture";
import { applyTransition, canTransition, sessionMsAt } from "@/server/services/session-clock";

describe("session clock", () => {
  const t0 = new Date("2026-01-01T10:00:00Z");
  const at = (s: number) => new Date(t0.getTime() + s * 1000);

  it("does not advance while paused and accumulates across resumes", () => {
    let s = { status: "draft", activeMs: 0, lastResumedAt: null as Date | null };
    s = { ...s, ...applyTransition(s, "start", t0) };
    expect(sessionMsAt(s, at(30))).toBe(30_000);
    s = { ...s, ...applyTransition(s, "pause", at(30)) };
    expect(sessionMsAt(s, at(300))).toBe(30_000); // paused 4.5 minutes – clock frozen
    s = { ...s, ...applyTransition(s, "resume", at(300)) };
    expect(sessionMsAt(s, at(310))).toBe(40_000);
    const end = applyTransition(s, "end", at(320));
    expect(end.activeMs).toBe(50_000);
    expect(end.status).toBe("ended");
  });

  it("rejects illegal transitions", () => {
    expect(canTransition("draft", "pause")).toBe(false);
    expect(canTransition("ended", "start")).toBe(false);
    expect(() => applyTransition({ status: "ended", activeMs: 1, lastResumedAt: null }, "resume")).toThrow();
  });
});

describe("passwords", () => {
  it("hashes with a salt and verifies", async () => {
    const a = await hashPassword("Correct horse 42");
    const b = await hashPassword("Correct horse 42");
    expect(a).not.toBe(b);
    expect(await verifyPassword("Correct horse 42", a)).toBe(true);
    expect(await verifyPassword("wrong", a)).toBe(false);
    expect(await verifyPassword("x", null)).toBe(false);
  });
  it("enforces the policy", () => {
    expect(passwordPolicy.check("short1")).toBe(false);
    expect(passwordPolicy.check("onlyletterslong")).toBe(false);
    expect(passwordPolicy.check("letters-and-1234")).toBe(true);
  });
});

describe("permissions", () => {
  it("routes each role to its home", () => {
    expect(homeFor(["student"])).toBe("/student");
    expect(homeFor(["faculty", "student"])).toBe("/faculty");
    expect(homeFor(["admin", "faculty"])).toBe("/admin");
  });
});

describe("validation", () => {
  it("requires a client event id for transitions", () => {
    expect(transitionSchema.safeParse({ action: "start" }).success).toBe(false);
    expect(transitionSchema.safeParse({ action: "start", clientEventId: "abcdefgh" }).success).toBe(true);
  });
  it("rejects malformed board ops", () => {
    const base = { id: crypto.randomUUID(), pageId: crypto.randomUUID(), tool: "pen", width: 4, opacity: 1, points: [[1, 2, 0.5, 3]], inputType: "pen", startedAtMs: 0, endedAtMs: 1, deletedAtMs: null, version: 1 };
    expect(boardOpsSchema.safeParse({ ops: [{ op: "stroke.upsert", opId: "x", stroke: { ...base, color: "#112233" } }] }).success).toBe(true);
    expect(boardOpsSchema.safeParse({ ops: [{ op: "stroke.upsert", opId: "x", stroke: { ...base, color: "red;drop" } }] }).success).toBe(false);
    expect(boardOpsSchema.safeParse({ ops: [] }).success).toBe(false);
  });
});

describe("whiteboard geometry", () => {
  const stroke: StrokeEl = { kind: "stroke", id: "s", pageId: "p", tool: "pen", color: "#000000", width: 4, opacity: 1, points: [[0, 0, 0.5, 0], [100, 0, 0.5, 10]], inputType: "pen", startedAtMs: 0, endedAtMs: 10, deletedAtMs: null, version: 1 };
  it("hit-tests strokes along their path", () => {
    expect(hitTest(stroke, 50, 2, 3)).toBe(true);
    expect(hitTest(stroke, 50, 40, 3)).toBe(false);
  });
  it("routes connectors to the edges of bound shapes", () => {
    const a: ObjectEl = { kind: "object", id: "a", pageId: "p", type: "rect", geometry: { x: 0, y: 0, w: 100, h: 100 }, style: { stroke: "#000000", strokeWidth: 2 }, text: null, assetId: null, createdAtMs: 0, modifiedAtMs: 0, deletedAtMs: null, version: 1 };
    const b: ObjectEl = { ...a, id: "b", geometry: { x: 300, y: 0, w: 100, h: 100 } };
    const conn: ObjectEl = { ...a, id: "c", type: "connector", geometry: { x: 50, y: 50, w: 300, h: 0, x2: 350, y2: 50, startBinding: "a", endBinding: "b" } };
    const all = new Map<string, BoardElement>([["a", a], ["b", b], ["c", conn]]);
    const [start, end] = linearEnds(conn, all);
    expect(start.x).toBeCloseTo(100);
    expect(end.x).toBeCloseTo(300);
    // Moving a bound shape moves the connector end.
    all.set("b", { ...b, geometry: { ...b.geometry, x: 500 } });
    expect(linearEnds(conn, all)[1].x).toBeCloseTo(500);
  });
});

describe("slide extraction", () => {
  it("extracts titles, bullets, tables and speaker notes from PPTX in order", async () => {
    const zip = new JSZip();
    const sld = (body: string) => `<p:sld xmlns:a="a" xmlns:p="p"><p:cSld><p:spTree>${body}</p:spTree></p:cSld></p:sld>`;
    const sp = (ph: string, ...paras: string[]) => `<p:sp><p:nvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:txBody>${paras.map((t) => `<a:p><a:r><a:t>${t}</a:t></a:r></a:p>`).join("")}</p:txBody></p:sp>`;
    zip.file("ppt/presentation.xml", `<p:presentation><p:sldIdLst><p:sldId id="1" r:id="rB"/><p:sldId id="2" r:id="rA"/></p:sldIdLst></p:presentation>`);
    zip.file("ppt/_rels/presentation.xml.rels", `<Relationships><Relationship Id="rA" Target="slides/slide1.xml"/><Relationship Id="rB" Target="slides/slide2.xml"/></Relationships>`);
    zip.file("ppt/slides/slide2.xml", sld(sp('<p:ph type="title"/>', "First") + sp("", "Point &amp; one")));
    zip.file("ppt/slides/slide1.xml", sld(sp('<p:ph type="ctrTitle"/>', "Second") + `<a:tbl><a:tr><a:tc><a:p><a:r><a:t>n</a:t></a:r></a:p></a:tc><a:tc><a:p><a:r><a:t>O(log n)</a:t></a:r></a:p></a:tc></a:tr></a:tbl>`));
    zip.file("ppt/slides/_rels/slide1.xml.rels", `<Relationships><Relationship Target="../notesSlides/notesSlide1.xml"/></Relationships>`);
    zip.file("ppt/notesSlides/notesSlide1.xml", sld(sp('<p:ph type="sldImg"/>') + sp('<p:ph type="body"/>', "Remember the base case") + sp('<p:ph type="sldNum"/>', "2")));
    const slides = await extractPptx(await zip.generateAsync({ type: "nodebuffer" }));
    expect(slides.map((s) => s.title)).toEqual(["First", "Second"]);
    expect(slides[0].bodyText).toBe("Point & one");
    expect(slides[1].bodyText).toContain("| n | O(log n) |");
    expect(slides[1].speakerNotes).toBe("Remember the base case");
  });

  it("rejects files that are not presentations", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", "<x/>");
    await expect(extractPptx(await zip.generateAsync({ type: "nodebuffer" }))).rejects.toThrow(/not a valid PowerPoint/);
  });
});
