import { ImageResponse } from "next/og";

export const runtime = "edge";

export const alt = "LectureLens — AI Lecture Intelligence for Colleges";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          justifyContent: "space-between",
          backgroundColor: "#0f172a",
          padding: "80px",
          fontFamily: "system-ui, sans-serif",
          color: "white",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div
            style={{
              width: "48px",
              height: "48px",
              borderRadius: "12px",
              backgroundColor: "#6366f1",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                width: "24px",
                height: "24px",
                borderRadius: "50%",
                border: "4px solid white",
              }}
            />
          </div>
          <span style={{ fontSize: "32px", fontWeight: "bold", letterSpacing: "-0.02em" }}>
            LectureLens
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "900px" }}>
          <span
            style={{
              fontSize: "18px",
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.1em",
              color: "#818cf8",
            }}
          >
            Voice · Smart Board · Slides · Study Hubs
          </span>
          <h1
            style={{
              fontSize: "56px",
              fontWeight: 800,
              lineHeight: 1.15,
              letterSpacing: "-0.03em",
              color: "#f8fafc",
            }}
          >
            Teach once. Every student gets the whole lecture.
          </h1>
          <p style={{ fontSize: "24px", color: "#94a3b8", lineHeight: 1.4 }}>
            Classroom capture with teacher-approved AI notes, spaced repetition flashcards, and quizzes.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "24px", fontSize: "18px", color: "#64748b" }}>
          <span>14-Day Free Pro Trial</span>
          <span>·</span>
          <span>Zero Hallucinations Review Gate</span>
          <span>·</span>
          <span>DPDP & FERPA Aligned</span>
        </div>
      </div>
    ),
    {
      ...size,
    },
  );
}
