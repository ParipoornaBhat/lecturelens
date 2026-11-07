# Agent 8 Handoff — Core Feature Video Pipeline (`core.mp4`)

## Overview

Agent 8 has implemented the dedicated video pipeline for the **LectureLens Core Feature Showcase** (`core.mp4`).
The video runs for ~90 seconds at 1080p, stays well below the 20 MB budget, and includes both a 720p mobile copy and a poster PNG frame in `demo/output/`.

---

## Deliverables & Commands

### 1. NPM Script Added
Added to root `package.json`:
```json
"demo:video:core": "tsx demo/core/index.ts"
```

### 2. Execution Command
```bash
pnpm demo:video:core
# Or against a custom URL:
pnpm demo:video:core --url=http://localhost:3000
```

### 3. Generated Artifacts in `demo/output/`
- **`demo/output/core.mp4`**: 1920×1080 (1080p), 30 fps, H.264 + AAC 96k, +faststart, target < 20 MB, ~90 s.
- **`demo/output/core-720p.mp4`**: 1280×720 (720p), 30 fps, H.264 copy for mobile previews.
- **`demo/output/core-poster.png`**: High-resolution video poster frame extracted at ~10% duration offset.

---

## File Ownership & Integrity

- **Files Owned & Created by Agent 8**:
  - `demo/core/index.ts`: Main orchestration pipeline (assets → seed → TTS → Playwright recording → FFmpeg muxing).
  - `demo/core/scenes.ts`: 12 scripted scenes with visual cursor actions, KaTeX highlights, and floating captions.
  - `demo/core/recorder.ts`: Playwright recording runner using fake audio capture pointing to `lecture.wav`.
  - `demo/core/seed.ts`: Deterministic seed ensuring Newton's Laws lecture, transcripts, OCR, KaTeX notes, and quiz exist.
  - `demo/core/assets.ts`: Asset loader prioritizing `demo/assets/`, with self-contained fallback generator in `demo/core/assets/`.
  - `demo/core/README.md`: Complete documentation and operational guide.
  - `package.json`: Added `demo:video:core` script.
- **Files Untouched**:
  - `demo/lib/**`: Strict read-only import of `demo/lib/{captions,cursor,ffmpeg,recorder,tts,types}.ts`. No edits made.
  - `demo/assets/**`: Owned by Agent 7; imported without modification.

---

## 12 Scripted Scenes Summary

| Scene | Name | Target Duration | Key Flow Captured |
|---|---|---|---|
| **Scene 1** | Capture Chooser | ~7.5s | Teacher dashboard → New lecture → Smartboard + live audio mode selection. |
| **Scene 2** | Live Whiteboard | ~8.5s | Canvas pointer strokes drawing mass block, force arrows $\vec{F}$ and $\vec{f}_k$, writing $F = ma$, audio meter & timer. |
| **Scene 3** | Slides Integration | ~7.5s | Side-by-side slides deck, slide progression to $F=ma$, timeline bookmark marked. |
| **Scene 4** | Blackboard Photo Upload | ~7.0s | Uploading `blackboard.jpg` into materials with automatic vision OCR confirmation. |
| **Scene 5** | Processing Pipeline | ~7.5s | `ProcessingTracker` ticking: transcribe → board OCR → notes → quiz. |
| **Scene 6** | Synced Transcript | ~7.5s | Interactive transcript: clicking timestamp line immediately seeks board and slides. |
| **Scene 7** | Whiteboard OCR Review | ~8.0s | Review Studio: photo & extracted LaTeX side by side → symbol refinement → Approve text. |
| **Scene 8** | Smart Notes with KaTeX | ~8.0s | KaTeX formulas ($F_{net} = ma$), "✎ From board page 1" chips, inline section edit. |
| **Scene 9** | Quiz Customization | ~8.0s | MCQs with explanations, question review & regenerate, attempts limit set to 3. |
| **Scene 10** | Publish Gate | ~8.0s | Review gate blockers detected → resolved → "Send to enrolled students" activated. |
| **Scene 11** | Student Study Hub | ~9.0s | Synced replay, grounded Ask AI with citations, interactive quiz (100% score), FSRS flashcard flip. |
| **Scene 12** | Outro | ~6.0s | 1080p logo, *"Lectures in. Notes, quizzes, and flashcards out."*, CTA button, URL. |

---

## Encoding Profile

- **Video**: `libx264`, `-preset slow`, `-crf 26`, `-pix_fmt yuv420p`, `-movflags +faststart`, `-r 30`
- **Audio**: `aac`, `-b:a 96k`, `-ar 44100`
- **Tooling**: Built using local `ffmpeg-static`, Edge-TTS / Piper TTS, and Playwright Chromium without any Remotion or paid SaaS tools.
