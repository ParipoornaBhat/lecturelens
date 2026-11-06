import { Suspense } from "react";
import { PageHeader, PageSkeleton, SectionCard } from "@/components/layout/page";
import { env } from "@/lib/env";
import { formatBytes } from "@/lib/format";
import { requirePagePermission } from "@/server/authz";
import { getSettings } from "@/server/services/admin";
import {
  getTextChain,
  getVisionChain,
  getSttChain,
  getActiveCooldowns,
  getProviderStatuses,
  getProviderTextModels,
  getProviderVisionModels,
  getProviderSttModels,
} from "@lecturelens/ai/chain";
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

  const textChain = getTextChain();
  const visionChain = getVisionChain();
  const sttChain = getSttChain();
  const cooldowns = getActiveCooldowns();
  const providerStatuses = getProviderStatuses();

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Institution settings"
        description="Retention, consent, and AI multi-provider chains. Fallback chains ensure uninterrupted service by switching providers upon rate limits or errors."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="grid content-start gap-6">
          <SectionCard
            title="AI provider chains"
            description="Active fallback chains per capability. If a hosted provider returns a 429 rate limit or 5xx error, generation automatically cascades to the next provider."
          >
            <div className="grid gap-4">
              <div className="rounded-lg border p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Notes, Quiz & Q&A Chain</span>
                  <span className="font-mono text-xs text-muted-foreground">AI_TEXT_CHAIN</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                  {textChain.map((p: string, idx: number) => {
                    const cd = cooldowns[p];
                    const models = getProviderTextModels(p);
                    return (
                      <div key={p} className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-2 py-0.5 font-medium ${
                            cd
                              ? "bg-destructive/10 text-destructive"
                              : p === "extractive"
                                ? "bg-muted text-muted-foreground"
                                : "bg-primary/10 text-primary"
                          }`}
                        >
                          {p}
                          {models[0] ? ` (${models[0]})` : ""}
                          {cd ? ` [${cd}s cooldown]` : ""}
                        </span>
                        {idx < textChain.length - 1 && <span className="text-muted-foreground">→</span>}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-lg border p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Board Handwriting / OCR Chain</span>
                  <span className="font-mono text-xs text-muted-foreground">AI_VISION_CHAIN</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                  {visionChain.map((p: string, idx: number) => {
                    const cd = cooldowns[p];
                    const models = getProviderVisionModels(p);
                    return (
                      <div key={p} className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-2 py-0.5 font-medium ${
                            cd ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"
                          }`}
                        >
                          {p}
                          {models[0] ? ` (${models[0]})` : ""}
                          {cd ? ` [${cd}s cooldown]` : ""}
                        </span>
                        {idx < visionChain.length - 1 && <span className="text-muted-foreground">→</span>}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-lg border p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Speech-to-Text Chain</span>
                  <span className="font-mono text-xs text-muted-foreground">AI_STT_CHAIN</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                  {sttChain.map((p: string, idx: number) => {
                    const cd = cooldowns[p];
                    const models = getProviderSttModels(p);
                    return (
                      <div key={p} className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-2 py-0.5 font-medium ${
                            cd
                              ? "bg-destructive/10 text-destructive"
                              : p === "local-whisper"
                                ? "bg-muted text-muted-foreground"
                                : "bg-primary/10 text-primary"
                          }`}
                        >
                          {p}
                          {models[0] ? ` (${models[0]})` : ""}
                          {cd ? ` [${cd}s cooldown]` : ""}
                        </span>
                        {idx < sttChain.length - 1 && <span className="text-muted-foreground">→</span>}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-lg border p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Provider Key Hygiene & Active Order</span>
                  <span className="font-mono text-xs text-muted-foreground">Security & Fallbacks</span>
                </div>
                <div className="mt-3 divide-y divide-border text-xs">
                  {providerStatuses.map((ps) => (
                    <div key={ps.provider} className="flex items-center justify-between py-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">{ps.provider}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            ps.keyPresent ? "bg-success/15 text-success" : "bg-warning/15 text-warning-foreground"
                          }`}
                        >
                          Key: {ps.keyPresent ? "Yes" : "No"}
                        </span>
                        {ps.isCoolingDown && (
                          <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                            Cooldown: {ps.cooldownRemaining}s
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <span>Text: {ps.activeOrder.text ? `#${ps.activeOrder.text}` : "Inactive"}</span>
                        <span>·</span>
                        <span>Vision: {ps.activeOrder.vision ? `#${ps.activeOrder.vision}` : "Inactive"}</span>
                        <span>·</span>
                        <span>STT: {ps.activeOrder.stt ? `#${ps.activeOrder.stt}` : "Inactive"}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="AI & delivery providers"
            description="Runs a live connectivity check against each provider in the active chains. API keys stay securely on the server."
          >
            <ProviderTest />
          </SectionCard>

          <SectionCard title="Policies">
            <SettingsForm
              rawAudioDays={Number(s["retention.raw_audio_days"] ?? 180)}
              intermediateDays={Number(s["retention.intermediate_days"] ?? 30)}
              requireConsent={s["capture.require_consent_confirmation"] !== false}
              allowTraining={s["ai.allow_external_training"] === true}
            />
          </SectionCard>
        </div>

        <SectionCard title="Deployment configuration" description="Read-only; set in the server environment.">
          <dl className="grid gap-2.5 text-sm">
            {[
              ["Text chain", textChain.join(" → ")],
              ["Vision chain", visionChain.join(" → ")],
              ["Speech-to-text chain", sttChain.join(" → ")],
              ["Worker concurrency", `${e.WORKER_CONCURRENCY} parallel jobs`],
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
