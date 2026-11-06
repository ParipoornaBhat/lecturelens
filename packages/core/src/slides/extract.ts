import JSZip from "jszip";

export type ExtractedSlide = {
  index: number;
  title: string | null;
  bodyText: string;
  speakerNotes: string | null;
};

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");

/** Paragraph texts from a DrawingML shape tree, preserving bullet structure line by line. */
function paragraphs(xml: string): string[] {
  const out: string[] = [];
  for (const p of xml.match(/<a:p[ >][\s\S]*?<\/a:p>/g) ?? []) {
    const lvl = /<a:pPr[^>]*\blvl="(\d)"/.exec(p)?.[1];
    const text = (p.match(/<a:t>([\s\S]*?)<\/a:t>|<a:t [^>]*>([\s\S]*?)<\/a:t>/g) ?? [])
      .map((t) => decodeXml(t.replace(/<[^>]+>/g, "")))
      .join("")
      .trim();
    if (text) out.push(`${"  ".repeat(Number(lvl ?? 0))}${text}`);
  }
  return out;
}

function shapes(xml: string) {
  return (xml.match(/<p:sp>[\s\S]*?<\/p:sp>|<p:sp [\s\S]*?<\/p:sp>/g) ?? []).map((sp) => ({
    isTitle: /<p:ph[^>]*type="(title|ctrTitle)"/.test(sp),
    isSlideNumber: /<p:ph[^>]*type="(sldNum|dt|ftr)"/.test(sp),
    lines: paragraphs(sp),
  }));
}

/** Extract titles, text and speaker notes from a .pptx (Office Open XML) file. */
export async function extractPptx(buf: Buffer): Promise<ExtractedSlide[]> {
  const zip = await JSZip.loadAsync(buf);
  const pres = await zip.file("ppt/presentation.xml")?.async("string");
  const rels = await zip.file("ppt/_rels/presentation.xml.rels")?.async("string");
  if (!pres || !rels) throw new Error("This file is not a valid PowerPoint (.pptx) presentation.");

  // Slide order comes from presentation.xml's sldIdLst â†’ relationship ids â†’ slide paths.
  const relMap = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) relMap.set(m[1], m[2]);
  for (const m of rels.matchAll(/<Relationship [^>]*Target="([^"]+)"[^>]*Id="([^"]+)"/g)) relMap.set(m[2], m[1]);
  const order = [...pres.matchAll(/<p:sldId [^>]*r:id="([^"]+)"/g)].map((m) => relMap.get(m[1])).filter(Boolean) as string[];

  const slides: ExtractedSlide[] = [];
  for (const [i, target] of order.entries()) {
    const path = `ppt/${target.replace(/^\/?ppt\//, "").replace(/^\.\.\//, "")}`;
    const xml = await zip.file(path)?.async("string");
    if (!xml) continue;
    const sh = shapes(xml).filter((s) => !s.isSlideNumber);
    const title = sh.find((s) => s.isTitle)?.lines.join(" ") || null;
    const body = sh.filter((s) => !s.isTitle).flatMap((s) => s.lines);

    // Tables
    for (const tbl of xml.match(/<a:tbl>[\s\S]*?<\/a:tbl>/g) ?? []) {
      for (const row of tbl.match(/<a:tr[ >][\s\S]*?<\/a:tr>/g) ?? []) {
        const cells = (row.match(/<a:tc[ >][\s\S]*?<\/a:tc>/g) ?? []).map((c) => paragraphs(c).join(" "));
        if (cells.some(Boolean)) body.push(`| ${cells.join(" | ")} |`);
      }
    }

    // Speaker notes: slideN.xml.rels â†’ notesSlide
    const slideRelsPath = path.replace(/slides\/(slide\d+\.xml)$/, "slides/_rels/$1.rels");
    const slideRels = await zip.file(slideRelsPath)?.async("string");
    let speakerNotes: string | null = null;
    const notesTarget = slideRels && /Target="([^"]*notesSlide\d+\.xml)"/.exec(slideRels)?.[1];
    if (notesTarget) {
      const notesXml = await zip.file(`ppt/${notesTarget.replace(/^\.\.\//, "")}`)?.async("string");
      if (notesXml) {
        speakerNotes =
          shapes(notesXml)
            .filter((s) => !s.isSlideNumber)
            .flatMap((s) => s.lines)
            .join("\n")
            .trim() || null;
      }
    }

    slides.push({ index: i, title, bodyText: body.join("\n"), speakerNotes });
  }
  if (!slides.length) throw new Error("No slides were found in this presentation.");
  return slides;
}

/** Extract text per page from a PDF deck (e.g. slides exported from PowerPoint/Keynote/Google Slides). */
export async function extractPdf(buf: Buffer): Promise<ExtractedSlide[]> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: false });
  return (text as string[]).map((pageText, index) => {
    const lines = pageText
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    return { index, title: lines[0]?.slice(0, 200) ?? null, bodyText: lines.slice(1).join("\n"), speakerNotes: null };
  });
}
