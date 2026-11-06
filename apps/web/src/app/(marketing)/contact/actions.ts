"use server";

import { z } from "zod";
import { db } from "@/db";
import { contactLeads } from "@/db/schema";
import { emailLayout, queueEmail } from "@/lib/services/mail";
import { env } from "@/lib/env";
import type { ActionResult } from "@/server/errors";

const contactLeadSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters."),
  email: z.string().email("Enter a valid email address."),
  phone: z.string().optional(),
  college: z.string().optional(),
  message: z.string().min(10, "Please provide a brief message (at least 10 characters)."),
});

export async function submitContactLeadAction(
  _prev: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const raw = Object.fromEntries(formData);
  const parsed = contactLeadSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the highlighted fields.",
      fieldErrors: z.flattenError(parsed.error).fieldErrors,
    };
  }

  const { name, email, phone, college, message } = parsed.data;

  // Insert lead into contact_leads
  const [lead] = await db
    .insert(contactLeads)
    .values({
      name,
      email: email.toLowerCase().trim(),
      phone: phone?.trim() || null,
      college: college?.trim() || null,
      message: message.trim(),
    })
    .returning();

  // Queue notification email to sales team
  const emailHtml = emailLayout({
    brand: env().APP_NAME,
    institution: college || "College Inquiry",
    heading: `New Lead: ${name}`,
    bodyHtml: `
      <p>A new demo inquiry was submitted via the contact form:</p>
      <ul>
        <li><strong>Name:</strong> ${name}</li>
        <li><strong>Email:</strong> ${email}</li>
        <li><strong>Phone:</strong> ${phone || "Not provided"}</li>
        <li><strong>Institution:</strong> ${college || "Not specified"}</li>
      </ul>
      <p><strong>Message:</strong></p>
      <blockquote style="border-left: 3px solid #6366f1; padding-left: 12px; margin-left: 0; color: #475569;">
        ${message.replace(/\n/g, "<br />")}
      </blockquote>
    `,
    footer: `Lead ID: ${lead.id}`,
  });

  await queueEmail({
    to: "sales@lecturelens.dev",
    toName: "LectureLens Sales",
    replyTo: email,
    subject: `[New Lead] ${college ? `${college} — ` : ""}${name}`,
    html: emailHtml,
    text: `New lead from ${name} (${email})\nCollege: ${college || "N/A"}\nPhone: ${phone || "N/A"}\n\nMessage:\n${message}`,
    kind: "sales_lead",
    relatedId: lead.id,
  });

  return {
    ok: true,
    message: "Thank you for reaching out! Our academic partnerships team will contact you within 24 hours.",
  };
}
