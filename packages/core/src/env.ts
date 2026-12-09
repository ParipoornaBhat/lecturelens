import { z } from "zod";

/**
 * Server environment, validated once on first access. Import only from server code.
 * Secrets in here must never be passed to Client Components.
 */
const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_NAME: z.string().default("LectureLens"),
    APP_URL: z.url().default("http://localhost:3000"),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
    SESSION_TTL_DAYS: z.coerce.number().int().positive().default(14),

    STORAGE_DRIVER: z.enum(["local", "s3", "cloudinary"]).default("local"),
    LOCAL_STORAGE_DIR: z.string().default("./storage"),
    OBJECT_STORAGE_ENDPOINT: z.string().optional(),
    OBJECT_STORAGE_REGION: z.string().default("us-east-1"),
    OBJECT_STORAGE_BUCKET: z.string().optional(),
    OBJECT_STORAGE_ACCESS_KEY: z.string().optional(),
    OBJECT_STORAGE_SECRET_KEY: z.string().optional(),
    OBJECT_STORAGE_FORCE_PATH_STYLE: z.stringbool().default(true),
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),
    CLOUDINARY_FOLDER: z.string().default("lecturelens"),
    // Free plan caps raw uploads at 10 MB, so files are split into parts below that.
    CLOUDINARY_MAX_PART_BYTES: z.coerce.number().int().min(1_000_000).max(100_000_000).default(9_500_000),
    CLOUDINARY_MAX_OBJECT_BYTES: z.coerce.number().int().positive().default(524_288_000),

    QUEUE_DRIVER: z.enum(["postgres", "bullmq"]).default("postgres"),
    REDIS_URL: z.string().optional(),
    WORKER_CONCURRENCY: z.coerce.number().int().positive().default(3),

    /** AI provider chain configuration */
    AI_TEXT_CHAIN: z.string().default("groq,gemini,openrouter,extractive"),
    AI_VISION_CHAIN: z.string().default("gemini,openrouter"),
    AI_STT_CHAIN: z.string().default("groq,local-whisper"),

    GROQ_API_KEY: z.string().optional(),
    GROQ_TEXT_MODELS: z.string().optional(),
    GROQ_VISION_MODELS: z.string().optional(),
    GROQ_STT_MODELS: z.string().optional(),

    GEMINI_API_KEY: z.string().optional(),
    GEMINI_TEXT_MODELS: z.string().optional(),
    GEMINI_VISION_MODELS: z.string().optional(),

    OPENROUTER_API_KEY: z.string().optional(),
    OPENROUTER_TEXT_MODELS: z.string().optional(),
    OPENROUTER_VISION_MODELS: z.string().optional(),

    OLLAMA_TEXT_MODELS: z.string().optional(),
    OLLAMA_VISION_MODELS: z.string().optional(),

    OPENAI_COMPATIBLE_API_KEY: z.string().optional(),
    OPENAI_COMPATIBLE_BASE_URL: z.string().optional(),
    OPENAI_COMPATIBLE_TEXT_MODELS: z.string().optional(),
    OPENAI_COMPATIBLE_VISION_MODELS: z.string().optional(),

    /** local-whisper = offline Whisper on this machine (no API key); openai-compatible = hosted Whisper API. */
    /** groq = Groq's hosted Whisper (free tier, very fast) – a preset of openai-compatible. */
    SPEECH_TO_TEXT_PROVIDER: z.enum(["mock", "openai-compatible", "local-whisper", "groq"]).default("mock"),
    /** Hugging Face ONNX Whisper model for local-whisper (base = fast on CPU; small = more accurate). */
    WHISPER_MODEL: z.string().default("onnx-community/whisper-base"),
    WHISPER_CACHE_DIR: z.string().optional(),
    SPEECH_TO_TEXT_API_KEY: z.string().optional(),
    /** Defaults per provider: groq → api.groq.com, openai-compatible → api.openai.com. */
    SPEECH_TO_TEXT_BASE_URL: z.string().optional(),
    /** Defaults per provider: groq → whisper-large-v3-turbo, openai-compatible → whisper-1. */
    SPEECH_TO_TEXT_MODEL: z.string().optional(),
    SPEECH_TO_TEXT_LANGUAGE: z.string().optional(),

    /** Board handwriting and blackboard photos → text with a vision model. openrouter = free vision models. */
    OCR_PROVIDER: z.enum(["mock", "openai-compatible", "openrouter"]).default("mock"),
    /** Falls back to LLM_API_KEY (handy when OCR and notes both use OpenRouter). */
    OCR_API_KEY: z.string().optional(),
    /** Comma-separated vision models, tried in order. */
    OCR_MODEL: z.string().optional(),
    OCR_BASE_URL: z.string().optional(),

    /**
     * "mock" = offline extractive generator built only from the captured lecture (clearly labelled).
     * "openrouter" = OpenRouter (free ":free" models) with automatic fallback across LLM_MODEL.
     */
    LLM_PROVIDER: z.enum(["mock", "openai-compatible", "anthropic", "ollama", "openrouter"]).default("mock"),
    /** Local LLM via Ollama (no API key needed). */
    OLLAMA_BASE_URL: z.string().default("http://localhost:11434"),
    /** Minimum context window; grows per request when a long lecture needs more. */
    OLLAMA_NUM_CTX: z.coerce.number().int().min(2048).max(131072).default(4096),
    LLM_API_KEY: z.string().optional(),
    /** For openrouter / openai-compatible a comma-separated list is tried in order (fallbacks). */
    LLM_MODEL: z.string().optional(),
    LLM_BASE_URL: z.string().optional(),

    /** Email delivery: log (store only, dev) | smtp | resend */
    MAIL_PROVIDER: z.enum(["log", "smtp", "resend"]).default("log"),
    MAIL_FROM: z.string().default("LectureLens <no-reply@lecturelens.local>"),
    SMTP_URL: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),
    /** Lifetime of the personal no-login lecture links emailed to students. */
    STUDENT_LINK_TTL_DAYS: z.coerce.number().int().positive().default(180),

    EMBEDDING_PROVIDER: z.enum(["none", "mock", "openai-compatible"]).default("none"),
    EMBEDDING_API_KEY: z.string().optional(),

    /** Capture limits */
    MAX_AUDIO_CHUNK_BYTES: z.coerce.number().int().positive().default(8 * 1024 * 1024),
    MAX_DECK_BYTES: z.coerce.number().int().positive().default(60 * 1024 * 1024),
    MAX_SNAPSHOT_BYTES: z.coerce.number().int().positive().default(6 * 1024 * 1024),
    MAX_LECTURE_MINUTES: z.coerce.number().int().positive().default(180),
    MAX_BOARD_PAGES: z.coerce.number().int().positive().default(30),

    /** Razorpay billing & subscription credentials */
    BILLING_ENABLED: z.stringbool().default(false),
    RAZORPAY_KEY_ID: z.string().optional(),
    RAZORPAY_KEY_SECRET: z.string().optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.STORAGE_DRIVER === "s3") {
      for (const key of ["OBJECT_STORAGE_BUCKET", "OBJECT_STORAGE_ACCESS_KEY", "OBJECT_STORAGE_SECRET_KEY"] as const) {
        if (!env[key]) ctx.addIssue({ code: "custom", path: [key], message: `${key} is required when STORAGE_DRIVER=s3` });
      }
    }
    if (env.STORAGE_DRIVER === "cloudinary") {
      for (const key of ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"] as const) {
        if (!env[key]) ctx.addIssue({ code: "custom", path: [key], message: `${key} is required when STORAGE_DRIVER=cloudinary` });
      }
    }
    if (env.QUEUE_DRIVER === "bullmq" && !env.REDIS_URL) {
      ctx.addIssue({ code: "custom", path: ["REDIS_URL"], message: "REDIS_URL is required when QUEUE_DRIVER=bullmq" });
    }
    const hasAnyLlmKey = Boolean(env.LLM_API_KEY || env.GROQ_API_KEY || env.GEMINI_API_KEY || env.OPENROUTER_API_KEY);
    if (env.LLM_PROVIDER !== "mock" && env.LLM_PROVIDER !== "ollama" && !hasAnyLlmKey) {
      ctx.addIssue({ code: "custom", path: ["LLM_API_KEY"], message: "LLM_API_KEY (or provider key) is required for a non-mock LLM provider" });
    }
    if (env.MAIL_PROVIDER === "smtp" && !env.SMTP_URL) ctx.addIssue({ code: "custom", path: ["SMTP_URL"], message: "SMTP_URL is required when MAIL_PROVIDER=smtp" });
    if (env.MAIL_PROVIDER === "resend" && !env.RESEND_API_KEY) ctx.addIssue({ code: "custom", path: ["RESEND_API_KEY"], message: "RESEND_API_KEY is required when MAIL_PROVIDER=resend" });
    if (env.OCR_PROVIDER !== "mock" && !env.OCR_API_KEY && !hasAnyLlmKey) {
      ctx.addIssue({ code: "custom", path: ["OCR_API_KEY"], message: "OCR_API_KEY (or LLM_API_KEY) is required for a non-mock OCR provider" });
    }
    if ((env.SPEECH_TO_TEXT_PROVIDER === "openai-compatible" || env.SPEECH_TO_TEXT_PROVIDER === "groq") && !env.SPEECH_TO_TEXT_API_KEY && !env.GROQ_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["SPEECH_TO_TEXT_API_KEY"],
        message: "SPEECH_TO_TEXT_API_KEY is required for a non-mock speech-to-text provider",
      });
    }
    if (env.NODE_ENV === "production") {
      for (const [key, value] of [
        ["SPEECH_TO_TEXT_PROVIDER", env.SPEECH_TO_TEXT_PROVIDER],
        ["LLM_PROVIDER", env.LLM_PROVIDER],
        ["OCR_PROVIDER", env.OCR_PROVIDER],
      ] as const) {
        if (value === "mock" && process.env.ALLOW_MOCK_PROVIDERS_IN_PRODUCTION !== "true") {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: `${key}=mock is not allowed in production (set ALLOW_MOCK_PROVIDERS_IN_PRODUCTION=true for demos)`,
          });
        }
      }
    }
    const isBillingEnabled = env.BILLING_ENABLED || Boolean(env.RAZORPAY_KEY_ID || env.RAZORPAY_KEY_SECRET || env.RAZORPAY_WEBHOOK_SECRET);
    if (env.NODE_ENV === "production" && isBillingEnabled) {
      for (const key of ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: `${key} is required when NODE_ENV=production and billing is enabled`,
          });
        }
      }
    }
  });

export { schema as envSchema };
export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `  • ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${details}\nSee .env.example for setup instructions.`);
  }
  cached = parsed.data;
  return cached;
}
