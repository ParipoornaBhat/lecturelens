# LectureLens Demo Video Pipeline 🎥

Reproducible, 100% free, automated demo video generation pipeline for **LectureLens**.

Generates an end-to-end, high-definition (1080p 30fps), narrated SaaS walkthrough tour video under 12 MB with synced voiceovers, an injected modern glassmorphic caption bar, smooth mouse cursor tracking, and highlighted click rings.

---

## ⚡ Quick Start

Ensure the database is seeded and the app is ready:

```bash
# 1. Seed demo data (if not already seeded)
pnpm db:seed

# 2. Run the SaaS tour video generator (~60 s, 1080p, < 12 MB)
pnpm demo:video:tour

# Alternatively:
pnpm demo:video
```

The script will automatically:
1. Detect or launch the Next.js dev server at `http://localhost:3000`.
2. Generate calm, natural voiceover audio clips for all 8 tour scenes using **Piper TTS** or **Edge-TTS** (free, offline/MIT, calm pace).
3. Launch Playwright in Chromium (1920x1080) and navigate the 8 scenes with smooth mouse movements, click ripples, and dynamic caption overlays.
4. Compose and encode the video with FFmpeg:
   - **`demo/output/tour.mp4`** (1080p H.264, CRF 26, 30 fps, AAC 96k audio, < 12 MB, ~60 s)
   - **`demo/output/tour-720p.mp4`** (720p web-ready lightweight copy)
   - **`demo/output/tour-poster.png`** (Clean poster frame for video players)

---

## 🏗️ Architecture & Reusable Helpers (`demo/lib/`)

The demo pipeline is structured into clean, modular TypeScript helpers so other agents (such as **Agent 8** for `demo:video:core`) can import and reuse them directly:

```
demo/
├── README.md               # Pipeline documentation
├── index.ts                # CLI entrypoint for pnpm demo:video / demo:video:tour
├── tour.ts                 # 8-scene SaaS walkthrough actions & narrations
├── lib/
│   ├── index.ts            # Clean single entrypoint re-exporting all lib helpers & types
│   ├── types.ts            # Scene, Helpers, Context, and Option definitions
│   ├── recorder.ts         # Playwright 1080p recording context & login helpers
│   ├── cursor.ts           # Injected smooth cursor & animated click ripples
│   ├── captions.ts         # Floating glassmorphic bottom caption bar
│   ├── tts.ts              # Free Piper TTS & Edge-TTS voiceover generation with silence fallback
│   └── ffmpeg.ts           # FFmpeg composition, 1080p CRF 26, 720p, poster PNG
├── assets/
│   ├── intro.html          # Branded 1080p intro slide
│   └── outro.html          # Branded 1080p outro slide ("Start free")
└── output/                 # Destination for final video, audio, and posters
```

### Module Reference for Agent 8 & Extensions

#### `demo/lib/recorder.ts`
- `startRecording(outputDir: string, options?: RecorderOptions): Promise<RecorderSession>`: Launches headless Chromium with fake audio/mic flags (`--use-fake-ui-for-media-stream`, `--use-file-for-fake-audio-capture`), 1920x1080 viewport, and Playwright video recording.
- `loginAs(page: Page, email: string, helpers: SceneHelpers, baseUrl?: string)`: Signs in using any seeded demo user (`admin@lecturelens.dev`, `priya.sharma@lecturelens.dev`, `hod@lecturelens.dev`, `aarav.patel@lecturelens.dev`, `owner@lecturelens.dev`) with standard password `Lecture123!`.

#### `demo/lib/cursor.ts`
- `initCursor(page: Page)`: Injects realistic SVG mouse pointer and ripple animation CSS.
- `moveCursor(page: Page, targetX: number, targetY: number, durationMs?: number)`: Smooth cubic bezier ease-out mouse movement.
- `clickCursor(page: Page, x?: number, y?: number)`: Triggers animated expanding indigo click ripple ring.
- `moveAndClick(page: Page, target: Locator | string, label?: string)`: Finds target bounding box, glides cursor to center, and triggers click ripple.
- `highlightElement(page: Page, target: Locator | string)`: Applies temporary accent glow ring.

#### `demo/lib/captions.ts`
- `initCaptions(page: Page)`: Injects floating dark slate glassmorphic pill bar with pulsing speaker badge.
- `setCaption(page: Page, text: string)`: Smoothly fades in the new scene narration text.
- `hideCaption(page: Page)`: Fades out the caption bar.

#### `demo/lib/tts.ts`
- `generateVoiceover(text: string, outputPath: string, options?: TTSOptions)`: Generates crisp voiceover using **Piper TTS** (if installed or specified in `PIPER_PATH`) or **Edge-TTS** (free, offline/MIT, calm pace). Falls back to calibrated silence if no TTS engine or network is available.
- `generateBatchVoiceovers(scenes, outputDir, options)`: Pre-generates all scene audios and returns their exact durations.
- `generateSilentAudio(durationSec, outputPath)`: Generates silent AAC audio matching duration for testing.

#### `demo/lib/ffmpeg.ts`
- `composeVideo({ videoInput, audioInput, output1080p, output720p, posterOutput, options })`: Muxes raw video and master audio into 1080p H.264 mp4 matching specification:
  ```bash
  ffmpeg -c:v libx264 -preset slow -crf 26 -pix_fmt yuv420p -movflags +faststart -c:a aac -b:a 96k
  ```
- `getDuration(filePath: string): Promise<number>`: Resolves exact media length in seconds.
- `concatAudio(audioPaths: string[], outputPath: string)`: Merges audio clips into master narration track.

---

## 🎬 8 Scenes in the SaaS Tour Walkthrough (`tour.mp4`)

| # | Scene | Route / Role | Narration / Actions |
|---|-------|--------------|---------------------|
| 1 | **Landing Page** | Public (`/`) | "LectureLens turns every lecture into reviewed notes, quizzes and flashcards." Highlights hero CTA and features. |
| 2 | **Capture Modes** | Faculty (`/faculty/lectures/new`) | Slides + audio and audio-only uploads (PDF + recording). Chooser cards and title input. |
| 3 | **HoD Approvals Queue** | HoD (`/hod/approvals`) | Department review before release. Highlights review policy gate and clicks approve. |
| 4 | **Student Study Hub** | Student (`/student`, `/student/lectures/[id]`) | Translates notes to Hindi, listens to voice playback (TTS), and highlights PDF export. |
| 5 | **Admin Structure & Roster** | Admin (`/admin/structure`, `/admin/classes`, `/admin/import`, `/admin/users`) | Branches -> classes -> CSV import of students -> send email invitation. |
| 6 | **Admin Billing** | Admin (`/admin/billing`) | Plan, usage meters, Razorpay checkout modal (test mode, stops before payment). |
| 7 | **Platform Console** | Platform Owner (`/platform`) | Multi-tenant fleet overview, active colleges, and Monthly Recurring Revenue (MRR). |
| 8 | **Outro** | Brand Slide (`outro.html`) | Branded logo + "Lectures in. Notes, quizzes, and flashcards out." + "Start free" + URL. |
