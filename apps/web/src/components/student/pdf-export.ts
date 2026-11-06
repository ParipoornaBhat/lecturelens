import { jsPDF } from "jspdf";
import type { StudentLectureView } from "@/server/services/learning";

/**
 * Generate and download a publication-quality PDF of the lecture notes.
 */
export async function downloadNotesPdf(view: StudentLectureView) {
  const doc = new jsPDF({
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 18;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const checkPageBreak = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - margin) {
      doc.addPage();
      y = margin;
      return true;
    }
    return false;
  };

  const l = view.lecture;

  // Header banner
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(100, 100, 110);
  doc.text((l.institution || "LectureLens").toUpperCase(), margin, y);
  y += 5;

  // Course Code & Title
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(79, 70, 229); // indigo
  doc.text(`${l.courseCode} · ${l.courseTitle}`, margin, y);
  y += 6;

  // Title
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(20, 20, 25);
  const titleLines = doc.splitTextToSize(l.title, contentWidth);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 7 + 2;

  // Metadata row (Teacher, Date, Duration)
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(120, 120, 130);
  const dateStr = new Date(l.date).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  doc.text(
    `Faculty: ${l.faculty ?? "Faculty"}   |   Date: ${dateStr}   |   Duration: ${Math.round(l.durationMs / 60000)} mins`,
    margin,
    y,
  );
  y += 6;

  // Divider line
  doc.setDrawColor(220, 220, 230);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  // Objectives
  if (l.objectives && l.objectives.length > 0) {
    checkPageBreak(25);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(30, 30, 40);
    doc.text("Learning Objectives", margin, y);
    y += 5;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(60, 60, 70);

    for (const obj of l.objectives) {
      const objLines = doc.splitTextToSize(`•  ${obj}`, contentWidth);
      checkPageBreak(objLines.length * 4.5);
      doc.text(objLines, margin, y);
      y += objLines.length * 4.5 + 1;
    }
    y += 4;
  }

  // Recap
  if (view.recap) {
    checkPageBreak(25);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(30, 30, 40);
    doc.text("Lecture Recap", margin, y);
    y += 5;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(70, 70, 80);
    const recapLines = doc.splitTextToSize(view.recap, contentWidth);
    checkPageBreak(recapLines.length * 4.5);
    doc.text(recapLines, margin, y);
    y += recapLines.length * 4.5 + 5;
  }

  // Sections
  const structured = view.sections.filter((s) => s.part === "structured" || s.part === "detailed");
  const displaySections = structured.length > 0 ? structured : view.sections;

  for (const s of displaySections) {
    checkPageBreak(20);

    // Section Heading
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(30, 30, 40);
    doc.text(s.heading, margin, y);
    y += 5;

    // Body (strip markdown tags for readable plain text PDF output)
    const cleanBody = s.body
      .replace(/#{1,6}\s+/g, "")
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/\*(.*?)\*/g, "$1")
      .replace(/`{1,3}(.*?)`{1,3}/g, "$1")
      .replace(/\[(.*?)\]\(.*?\)/g, "$1");

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(60, 60, 70);

    const paragraphs = cleanBody.split("\n\n");
    for (const para of paragraphs) {
      if (!para.trim()) continue;
      const lines = doc.splitTextToSize(para.trim(), contentWidth);
      checkPageBreak(lines.length * 4.5 + 3);
      doc.text(lines, margin, y);
      y += lines.length * 4.5 + 3;
    }
    y += 3;
  }

  // Glossary
  if (view.glossary && view.glossary.length > 0) {
    checkPageBreak(25);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(30, 30, 40);
    doc.text("Key Terms & Glossary", margin, y);
    y += 6;

    for (const item of view.glossary) {
      checkPageBreak(12);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(40, 40, 50);
      doc.text(`${item.term}:`, margin, y);

      doc.setFont("helvetica", "normal");
      doc.setTextColor(70, 70, 80);
      const defLines = doc.splitTextToSize(item.definition, contentWidth - 30);
      doc.text(defLines, margin + 30, y);
      y += Math.max(1, defLines.length) * 4.5 + 2;
    }
  }

  // Footer page numbers
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 160);
    doc.text(
      `LectureLens · ${l.courseCode} · Page ${i} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: "center" },
    );
  }

  const safeFilename = `${l.courseCode}_${l.title}`.replace(/[^a-z0-9_-]/gi, "_").slice(0, 40);
  doc.save(`${safeFilename}_notes.pdf`);
}
