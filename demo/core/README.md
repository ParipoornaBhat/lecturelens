# LectureLens Core Feature Video Pipeline (`core.mp4`)

Automated, deterministic video generation pipeline for the **LectureLens Core Feature Showcase** (`core.mp4`).

This pipeline captures the complete end-to-end lecture journey: live smartboard teaching, audio transcription, slide synchronization, blackboard photo OCR, smart notes with KaTeX formulas, adaptive quizzes, teacher review gate, and the student study hub with grounded Ask AI.

---

## Deliverables & Technical Specifications

| Deliverable | Target Path | Resolution / Spec | Constraints |
|---|---|---|---|
| **Master Video** | `demo/output/core.mp4` | 1920×1080 (1080p), 30 fps | **< 20 MB**, ~90 seconds |
| **Mobile Video** | `demo/output/core-720p.mp4` | 1280×720 (720p), 30 fps | Scaled down, fast mobile streaming |
| **Poster Frame** | `demo/output/core-poster.png` | 1920×1080 PNG | Representative frame at ~10% offset |

### FFmpeg Encoding Profile
- **Video Codec**: `libx264`
- **Preset**: `slow`
- **Rate Control**: `-crf 26`
- **Pixel Format**: `yuv420p`
- **Framerate**: `-r 30` (capped at 30 fps)
- **Fast Start**: `-movflags +faststart` (web streaming optimization)
- **Audio Codec**: `aac`
- **Audio Bitrate**: `-b:a 96k`, 44.1 kHz stereo

---

## 100% Free Tooling Architecture

No paid SaaS, no Remotion, and no cloud rendering required:
- **Automation Engine**: Playwright Chromium with virtual 1080p viewport (1920×1080)
- **Audio Voiceover**: Edge-TTS / Piper TTS with local speech synthesis
- **Synthetic Mic Input**: Chromium fake audio capture (`--use-fake-ui-for-media-stream --use-file-for-fake-audio-capture=demo/assets/lecture.wav`)
- **Video Transcoding**: `ffmpeg-static` binary bundled in node_modules
- **Visual Enhancements**:
  - CSS cursor highlight ripple ring on every click
  - Cubic-eased smooth mouse pointer movements (`demo/lib/cursor.ts`)
  - Floating pill caption overlay with narration status (`demo/lib/captions.ts`)

---

## The 12 Scripted Scenes (~90 Seconds)

1. **Teacher Dashboard & Capture Chooser** (~7.5s):
   - Teacher signs in (`priya.sharma@lecturelens.dev`)
   - Clicks "Add a lecture" (`/faculty/lectures/new`)
   - Highlights capture modes: Teach Live (Smartboard + mic), Upload a Recording, Slides + Board
   - Enters title: *"Newton's Laws of Motion: F = ma & Applications"*
2. **Live Whiteboard with Active Audio Meter & Timer** (~8.5s):
   - Opens live workspace (`/faculty/lectures/[id]/live`)
   - Scripted pointer strokes draw a physical mass block on the canvas
   - Draws applied force arrow ($\vec{F}$), opposing friction ($\vec{f}_k$), and writes $F = ma$
   - Real-time audio meter and session clock are running
3. **Slide Integration beside Board & Timeline Bookmarks** (~7.5s):
   - Slides panel open beside the board
   - Advances from Slide 1 to Slide 2 (*"Second Law: F = ma"*)
   - Clicks "Mark moment" to record an important timestamp bookmark
4. **Blackboard Photo Upload** (~7.0s):
   - Navigates to materials upload section
   - Uploads `blackboard.jpg` (chalk-drawn FBD with force vectors)
   - Toast confirmation confirms OCR queueing
5. **Autonomous AI Processing Pipeline** (~7.5s):
   - Displays `ProcessingTracker` ticking through all steps:
     - Verify & transcribe audio (Completed ✓)
     - Board OCR & handwriting (Completed ✓)
     - Structured notes & LaTeX formulas (Completed ✓)
     - Adaptive quiz generation (Completed ✓)
     - Study aids & quality check (Completed ✓)
6. **Synchronized Transcript Jump** (~7.5s):
   - Interacts with live transcript lines
   - Clicks timestamp: board canvas and slides instantly seek to that moment
7. **Whiteboard OCR Side-by-Side Review** (~8.0s):
   - Opens Review Studio (`/faculty/lectures/[id]/review`) → "Board pages" tab
   - Displays blackboard photo on left and parsed KaTeX math on right ($F_{net} = m \cdot a$)
   - Teacher edits/refines a character and clicks "Approve text"
8. **Smart Notes with KaTeX Formulas & Board Citations** (~8.0s):
   - Navigates to "Notes" tab
   - Displays formatted LaTeX equations ($$F_{net} = m \cdot a$$) and "✎ From board page 1" chips
   - Teacher clicks "Edit section", adds note clarification, and saves
9. **Quiz Review, Flagging, and Attempt Limits** (~8.0s):
   - Navigates to "Quiz" tab
   - Views MCQ questions with full explanations
   - Flags question 2 for review and regenerates question
   - Sets student attempts allowed to `3` in settings sidebar
10. **Publish Gate & Authorization** (~8.0s):
    - Navigates to "Send" tab
    - Review gate blocks publishing with pending items checklist
    - Resolves items → checklist turns all green
    - Primary "Send to enrolled students" button activates → clicks send
11. **Student Study Hub with Grounded Ask AI** (~9.0s):
    - Opens student view (`/student/lectures/[id]`)
    - Shows synchronized lecture replay
    - Student types in Ask AI: *"What is Newton's second law?"*
    - Strictly grounded AI response answers with citation back to the lecture timestamp
    - Student answers Quiz question (selects 15 N) → receives instant 100% score
    - Flips FSRS flashcard to reveal equation
12. **Outro & Call to Action** (~6.0s):
    - 1080p full-screen outro (`demo/assets/outro.html`)
    - Logo, brand tagline: *"Lectures in. Notes, quizzes, and flashcards out."*
    - "Start free" CTA button and `lecturelens.dev` URL

---

## Quick Start & Running the Pipeline

Ensure dependencies are installed and the database is initialized:

```bash
# 1. Run database seed (if not already done)
pnpm db:seed

# 2. Run the core feature video pipeline
pnpm demo:video:core
```

You can optionally specify a custom server URL:

```bash
pnpm demo:video:core --url=http://localhost:3000
```

All outputs will be saved to `demo/output/`:
- `demo/output/core.mp4`
- `demo/output/core-720p.mp4`
- `demo/output/core-poster.png`
