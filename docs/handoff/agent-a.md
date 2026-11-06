# Agent A Handoff Note: AI Provider Chains & Usage

## Scope & Owned Files
- `packages/ai/**`
- `packages/core/src/env.ts` (AI section)
- `apps/web/src/server/actions/ai.ts`
- `apps/web/src/app/(app)/admin/settings/**`
- `packages/core/src/services/usage.ts` (`recordUsage()` & `getUsage()`)

---

## What was Built

### 1. Provider Registry & Presets (`packages/ai/src/chain.ts`)
- Presets registered:
  - `groq` (`https://api.groq.com/openai/v1`)
  - `gemini` (`https://generativelanguage.googleapis.com/v1beta/openai`)
  - `openrouter` (`https://openrouter.ai/api/v1`)
  - `ollama` (`http://localhost:11434/v1`)
  - `openai-compatible` (custom or `https://api.openai.com/v1`)
  - `extractive` (offline deterministic)
  - `local-whisper` (offline Hugging Face ONNX Whisper)

### 2. Environment Chains & Backward Compatibility
- Chains:
  - `AI_TEXT_CHAIN`: default `"groq,gemini,openrouter,extractive"`
  - `AI_VISION_CHAIN`: default `"gemini,openrouter"`
  - `AI_STT_CHAIN`: default `"groq,local-whisper"`
- Per-provider keys and model lists supported:
  - `GROQ_API_KEY`, `GROQ_TEXT_MODELS`, `GROQ_VISION_MODELS`, `GROQ_STT_MODELS`
  - `GEMINI_API_KEY`, `GEMINI_TEXT_MODELS`, `GEMINI_VISION_MODELS`
  - `OPENROUTER_API_KEY`, `OPENROUTER_TEXT_MODELS`, `OPENROUTER_VISION_MODELS`
  - `OLLAMA_BASE_URL`, `OLLAMA_TEXT_MODELS`, `OLLAMA_VISION_MODELS`
  - `OPENAI_COMPATIBLE_API_KEY`, `OPENAI_COMPATIBLE_TEXT_MODELS`, `OPENAI_COMPATIBLE_VISION_MODELS`
- Full backward compatibility maintained for `LLM_PROVIDER`, `OCR_PROVIDER`, and `SPEECH_TO_TEXT_PROVIDER`.

### 3. Fallback & Cooldown Mechanism
- On HTTP 429: parses `retry-after` header (or defaults to 60s) and places the provider into an in-memory cooldown. Subsequent requests skip cooled-down providers until expiration.
- Cascading fallback: on 429, 5xx, timeout, empty reply, or schema validation failure, requests cascade to the next model for that provider, then to the next provider in the chain.
- If all hosted providers in the text chain fail, `ChainedGenerators` catches and falls back to offline `ExtractiveGenerators`.

### 4. Answering Provider & Model Recorded in `aiGenerationRuns`
- `ChainedStructuredModel` returns `{ data, inputTokens, outputTokens, model, provider }`.
- `LlmGenerators` propagates the answering provider and model into `GenerationMeta`, which is recorded into `aiGenerationRuns` upon job step completion.

### 5. Atomic Usage Recording (`@lecturelens/core/services/usage`)
- `recordUsage(institutionId: string, increments: UsageIncrements)`:
  - Atomically increments `aiRuns`, `ocrPages`, `audioSeconds`, and `storageBytes` in `usage_counters` table for current month (`YYYY-MM`).
- `getUsage(institutionId: string, month?: string)`:
  - Retrieves current monthly usage counters.

### 6. Speed & Translation
- Parallel chunk transcription via worker concurrency (`WORKER_CONCURRENCY`, default 3).
- Parallel notes, quiz, and study aids (`parallel = true` on `ChainedGenerators`).
- OCR processes board images 3 pages at a time.
- Notes translation function:
  - Core: `translateNotesContent(notes, lang: "kn" | "hi")` in `@lecturelens/ai/generation`.
  - Server action: `translateNotes(lectureId, lang: "kn" | "hi")` in `apps/web/src/server/actions/ai.ts`.
  - Preserves Markdown structure, headings, lists, LaTeX equations (`$...$`, `$$...$$`), and code.

### 7. Admin Settings & Test Providers
- `/admin/settings` displays active chain sequences per capability (`AI_TEXT_CHAIN`, `AI_VISION_CHAIN`, `AI_STT_CHAIN`) with active cooldown badges.
- "Test providers" button runs live connectivity checks against every provider in each active chain and reports status, latency, and details.

### 8. Tests
- `tests/unit/ai-chain.test.ts`:
  - 429 rate limit fallback across Groq -> Gemini -> OpenRouter.
  - Cooldown timer activation and skipping.
  - Schema repair and model fallbacks on empty responses.
  - Retry-after header parsing (numeric and RFC 7231 date).
  - Atomic `recordUsage()` incrementing `usage_counters` in PostgreSQL.
  - Notes translation to Kannada preserving LaTeX math, with offline fallback.

---

## Handoff Information for Other Agents
- **For Agent D (Billing & Limits)**:
  - Use `recordUsage(institutionId, { aiRuns, ocrPages, audioSeconds, storageBytes })` from `@lecturelens/core/services/usage`.
  - Use `getUsage(institutionId)` to inspect current month counters.
- **For Agent E (Student Experience)**:
  - To translate notes on the student study hub, call `translateNotes(lectureId, "kn" | "hi")` from `@/server/actions/ai` (or `translateNotesContent` from `@lecturelens/ai/generation`).

---

## Recommended Conventional Commit
`feat(ai): implement multi-provider fallback chains, cooldowns and usage recording`
