import { Suspense } from "react";
import { PageHeader, PageSkeleton, SectionCard } from "@/components/layout/page";
import { env } from "@/lib/env";
import { formatBytes } from "@/lib/format";
import { requirePagePermission } from "@/server/authz";
import { aiConfig } from "@/lib/ai/config";
import { getSettings } from "@/server/services/admin";
import { ProviderTest } from "./provider-test";
import { SettingsForm } from "./settings-form";

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  const user = await requirePagePermission("settings.manage");
  const s = await getSettings(user.institutionId);
  const e = env();
  const ai = aiConfig();
  return (
    <>
      <PageHeader eyebrow="Administration" title="Institution settings" description="Retention, consent and AI usage policies. These controls help align deployment with your institution's policies — they do not by themselves guarantee legal compliance." />
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="grid content-start gap-6">
          <SectionCard title="Policies">
            <SettingsForm
              rawAudioDays={Number(s["retention.raw_audio_days"] ?? 180)}
              intermediateDays={Number(s["retention.intermediate_days"] ?? 30)}
              requireConsent={s["capture.require_consent_confirmation"] !== false}
              allowTraining={s["ai.allow_external_training"] === true}
            />
          </SectionCard>
          <SectionCard title="AI & delivery providers" description="Runs a live check against each configured provider. API keys stay on the server.">
            <ProviderTest />
          </SectionCard>
        </div>
        <SectionCard title="Deployment configuration" description="Read-only; set in the server environment.">
          <dl className="grid gap-2.5 text-sm">
            {[
              ["Speech-to-text", e.SPEECH_TO_TEXT_PROVIDER === "mock" ? "Mock (development)" : `${e.SPEECH_TO_TEXT_PROVIDER} · ${ai.stt.model}`],
              ["Handwriting / OCR", e.OCR_PROVIDER === "mock" ? "Off (faculty describe handwriting)" : `${e.OCR_PROVIDER} · ${ai.ocr.models[0]}`],
              ["Language model", e.LLM_PROVIDER === "mock" ? "Offline generator" : `${e.LLM_PROVIDER} · ${ai.llm.models[0]}${ai.llm.models.length > 1 ? ` (+${ai.llm.models.length - 1} fallback)` : ""}`],
              ["Email", e.MAIL_PROVIDER === "log" ? "Stored only (development)" : e.MAIL_PROVIDER],
              ["Embeddings", e.EMBEDDING_PROVIDER],
              ["Storage", e.STORAGE_DRIVER === "s3" ? `S3-compatible · ${e.OBJECT_STORAGE_BUCKET}` : "Local disk (development)"],
              ["Queue", e.QUEUE_DRIVER],
              ["Max audio chunk", formatBytes(e.MAX_AUDIO_CHUNK_BYTES)],
              ["Max slide deck", formatBytes(e.MAX_DECK_BYTES)],
              ["Max lecture length", `${e.MAX_LECTURE_MINUTES} min`],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="text-right font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </SectionCard>
      </div>
    </>
  );
}
