"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { lectureNotes, noteSections } from "@/db/schema";
import {
  getTextChain,
  getVisionChain,
  getSttChain,
  testProvider,
  getActiveCooldowns,
  getProviderStatuses,
  type ProviderCheckResult,
} from "@lecturelens/ai/chain";
import {
  translateNotesContent,
  type TranslatedNotes,
} from "@lecturelens/ai/generation";
import { env } from "@/lib/env";
import { audit } from "../audit";
import { assertPermission, requireApiUser } from "../authz";

export type ProviderCheck = ProviderCheckResult;

/**
 * Live connectivity and health check against every provider in each active chain (admin only).
 */
export async function testProvidersAction(): Promise<
  { ok: true; checks: ProviderCheck[] } | { ok: false; error: string }
> {
  const user = await requireApiUser();
  try {
    assertPermission(user, "settings.manage");
  } catch {
    return { ok: false, error: "You don't have permission to test providers." };
  }

  const checks: ProviderCheck[] = [];

  // 1. Text chain providers
  const textChain = getTextChain();
  for (const p of textChain) {
    const res = await testProvider("text", p);
    checks.push(res);
  }

  // 2. Vision chain providers
  const visionChain = getVisionChain();
  for (const p of visionChain) {
    const res = await testProvider("vision", p);
    checks.push(res);
  }

  // 3. STT chain providers
  const sttChain = getSttChain();
  for (const p of sttChain) {
    const res = await testProvider("stt", p);
    checks.push(res);
  }

  // 4. Email delivery
  const e = env();
  if (e.MAIL_PROVIDER === "log") {
    checks.push({
      name: "Email: Log (stored only)",
      provider: "log",
      ok: true,
      mock: true,
      detail: "Emails are stored in Admin → Email outbox but not delivered. Set MAIL_PROVIDER=smtp or resend to send.",
    });
  } else if (e.MAIL_PROVIDER === "smtp") {
    try {
      const nodemailer = await import("nodemailer");
      await nodemailer.createTransport(e.SMTP_URL!).verify();
      checks.push({
        name: "Email: SMTP",
        provider: "smtp",
        ok: true,
        mock: false,
        detail: "SMTP server accepted the connection.",
      });
    } catch (err) {
      checks.push({
        name: "Email: SMTP",
        provider: "smtp",
        ok: false,
        mock: false,
        detail: (err as Error).message,
      });
    }
  } else {
    checks.push({
      name: "Email: Resend",
      provider: "resend",
      ok: !!e.RESEND_API_KEY,
      mock: false,
      detail: e.RESEND_API_KEY ? "Resend API key configured." : "RESEND_API_KEY missing.",
    });
  }

  await audit({
    institutionId: user.institutionId,
    actorId: user.id,
    action: "settings.providers_tested",
    entityType: "settings",
    metadata: { results: checks.map((c) => `${c.name}:${c.ok ? "ok" : "fail"}`) },
  });

  return { ok: true, checks };
}

/**
 * Returns active AI chains, presets, and any current cooldowns.
 */
export async function getAiChainsAction() {
  await requireApiUser();
  return {
    textChain: getTextChain(),
    visionChain: getVisionChain(),
    sttChain: getSttChain(),
    cooldowns: getActiveCooldowns(),
    providers: getProviderStatuses(),
  };
}

/**
 * Translate lecture notes to Kannada ('kn') or Hindi ('hi') preserving markdown & LaTeX.
 */
export async function translateNotes(
  lectureId: string,
  lang: "kn" | "hi",
): Promise<{ ok: true; notes: TranslatedNotes } | { ok: false; error: string }> {
  try {
    await requireApiUser();
    if (lang !== "kn" && lang !== "hi") {
      return { ok: false, error: "Supported languages are Kannada (kn) and Hindi (hi)." };
    }

    const [note] = await db
      .select()
      .from(lectureNotes)
      .where(and(eq(lectureNotes.sessionId, lectureId), eq(lectureNotes.style, "detailed")))
      .limit(1);

    if (!note) {
      return { ok: false, error: "No detailed notes found for this lecture." };
    }

    const sections = await db
      .select()
      .from(noteSections)
      .where(eq(noteSections.noteId, note.id))
      .orderBy(noteSections.position);

    const recapSection = sections.find((s) => s.kind === "recap");
    const recap = recapSection?.bodyMarkdown ?? "";
    const otherSections = sections
      .filter((s) => s.kind !== "recap")
      .map((s) => ({
        id: s.id,
        heading: s.heading,
        bodyMarkdown: s.bodyMarkdown,
      }));

    const translated = await translateNotesContent({ recap, sections: otherSections }, lang);

    return { ok: true, notes: translated };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
