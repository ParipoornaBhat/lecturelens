import "server-only";
import { eq } from "drizzle-orm";
import { db, type Tx } from "@lecturelens/db";
import { emailMessages } from "@lecturelens/db/schema";
import { env } from "../env";
import { createLogger } from "../logging";
import { enqueue } from "../queue";

const log = createLogger("mail");

export type OutgoingEmail = {
  institutionId?: string | null;
  to: string;
  toName?: string | null;
  replyTo?: string | null;
  subject: string;
  html: string;
  text: string;
  kind: string;
  relatedId?: string | null;
};

/** Queue an email (outbox pattern). Delivery happens in the worker with retries. */
export async function queueEmail(msg: OutgoingEmail, tx?: Tx) {
  const [row] = await (tx ?? db)
    .insert(emailMessages)
    .values({
      institutionId: msg.institutionId ?? null,
      toEmail: msg.to,
      toName: msg.toName ?? null,
      replyTo: msg.replyTo ?? null,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      kind: msg.kind,
      relatedId: msg.relatedId ?? null,
    })
    .returning({ id: emailMessages.id });
  if (!tx) await enqueue("send-email", { messageId: row.id }, { dedupeKey: `email:${row.id}`, maxAttempts: 6 });
  return row.id;
}

export async function enqueueEmailDelivery(ids: string[]) {
  for (const id of ids) await enqueue("send-email", { messageId: id }, { dedupeKey: `email:${id}`, maxAttempts: 6 });
}

interface MailProvider {
  name: string;
  send(m: { to: string; toName?: string | null; replyTo?: string | null; subject: string; html: string; text: string }): Promise<void>;
}

const logProvider: MailProvider = {
  name: "log",
  async send(m) {
    log.info("[DEV MAIL] email stored, not sent (MAIL_PROVIDER=log)", { to: m.to, subject: m.subject });
  },
};

const resendProvider: MailProvider = {
  name: "resend",
  async send(m) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env().RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env().MAIL_FROM, to: [m.to], subject: m.subject, html: m.html, text: m.text, reply_to: m.replyTo ?? undefined }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
  },
};

let smtp: MailProvider | undefined;
async function smtpProvider(): Promise<MailProvider> {
  if (smtp) return smtp;
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport(env().SMTP_URL!);
  smtp = {
    name: "smtp",
    async send(m) {
      await transport.sendMail({ from: env().MAIL_FROM, to: m.toName ? `"${m.toName.replace(/"/g, "")}" <${m.to}>` : m.to, replyTo: m.replyTo ?? undefined, subject: m.subject, html: m.html, text: m.text });
    },
  };
  return smtp;
}

async function provider(): Promise<MailProvider> {
  const p = env().MAIL_PROVIDER;
  return p === "resend" ? resendProvider : p === "smtp" ? smtpProvider() : logProvider;
}

/** Worker job: deliver one queued email. Idempotent â€“ sent messages are skipped. */
export async function deliverEmailJob(messageId: string, opts: { finalAttempt: boolean }) {
  const [m] = await db.select().from(emailMessages).where(eq(emailMessages.id, messageId));
  if (!m || m.status === "completed") return { skipped: true };
  const p = await provider();
  try {
    await p.send({ to: m.toEmail, toName: m.toName, replyTo: m.replyTo, subject: m.subject, html: m.html, text: m.text });
    await db.update(emailMessages).set({ status: "completed", sentAt: new Date(), provider: p.name, attempts: m.attempts + 1, error: null }).where(eq(emailMessages.id, messageId));
    return { sent: true, provider: p.name };
  } catch (err) {
    await db
      .update(emailMessages)
      .set({ status: opts.finalAttempt ? "failed" : "queued", attempts: m.attempts + 1, error: (err as Error).message.slice(0, 500), provider: p.name })
      .where(eq(emailMessages.id, messageId));
    throw err;
  }
}

/* --------------------------------- Templates --------------------------------- */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function emailLayout(opts: { brand: string; institution: string; heading: string; bodyHtml: string; cta?: { href: string; label: string }; footer?: string }) {
  return `<!doctype html><html><body style="margin:0;background:#f4f5fa;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#1f2333">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e3e5ef">
<tr><td style="background:#4338ca;color:#fff;padding:18px 24px;font-weight:600;font-size:15px">${esc(opts.brand)} <span style="opacity:.75;font-weight:400">Â· ${esc(opts.institution)}</span></td></tr>
<tr><td style="padding:26px 24px 8px"><h1 style="margin:0 0 12px;font-size:20px;line-height:1.3">${esc(opts.heading)}</h1>${opts.bodyHtml}</td></tr>
${opts.cta ? `<tr><td style="padding:8px 24px 26px"><a href="${esc(opts.cta.href)}" style="display:inline-block;background:#4338ca;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600">${esc(opts.cta.label)}</a></td></tr>` : ""}
<tr><td style="padding:16px 24px;border-top:1px solid #eceef5;font-size:12px;color:#6b7083">${esc(opts.footer ?? "")}</td></tr>
</table></td></tr></table></body></html>`;
}

export { esc as escapeHtml };
