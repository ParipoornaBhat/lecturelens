import type { Metadata } from "next";
import { Building2, Mail, MapPin, MessageSquare, Phone } from "lucide-react";
import { Card } from "@/components/ui/card";
import { ContactForm } from "./contact-form";

export const metadata: Metadata = {
  title: "Contact Academic Partnerships & Sales — LectureLens",
  description:
    "Schedule a custom institution demonstration, discuss campus-wide deployment, or get in touch with our technical team.",
};

export default function ContactPage() {
  return (
    <div className="py-20">
      <div className="mx-auto max-w-6xl px-5">
        <div className="grid gap-12 lg:grid-cols-[1fr_400px]">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
              <MessageSquare className="size-3.5" />
              <span>Let&apos;s talk about your classrooms</span>
            </div>
            <h1 className="mt-4 text-3xl font-bold tracking-tight md:text-5xl">
              Get in touch with our academic team
            </h1>
            <p className="mt-3 text-muted-foreground leading-relaxed">
              Whether you are an HoD looking to trial LectureLens in your department, an administrator planning a
              campus-wide rollout, or have technical questions about our review gate: we are here to assist.
            </p>

            <div className="mt-8">
              <Card className="p-6 md:p-8 border-border shadow-xs">
                <ContactForm />
              </Card>
            </div>
          </div>

          <div className="space-y-6 lg:mt-16">
            <Card className="p-6 border-border bg-surface/50 space-y-4">
              <h3 className="font-semibold text-foreground">Direct Inquiries</h3>
              <div className="space-y-3 text-xs text-muted-foreground">
                <div className="flex items-center gap-3">
                  <Mail className="size-4 text-primary" />
                  <span>sales@lecturelens.dev</span>
                </div>
                <div className="flex items-center gap-3">
                  <Phone className="size-4 text-primary" />
                  <span>+91 80 4567 8900</span>
                </div>
                <div className="flex items-center gap-3">
                  <MapPin className="size-4 text-primary" />
                  <span>Bangalore, Karnataka, India</span>
                </div>
              </div>
            </Card>

            <Card className="p-6 border-border bg-surface/50">
              <h3 className="font-semibold text-foreground">Self-Serve Setup</h3>
              <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
                Ready to try right now without waiting? You can spin up an institution and start a 14-day free Pro
                trial instantly.
              </p>
              <div className="mt-4">
                <a
                  href="/signup"
                  className="text-xs font-semibold text-primary underline underline-offset-4 hover:text-primary/80"
                >
                  Create institution trial &rarr;
                </a>
              </div>
            </Card>

            <Card className="p-6 border-border bg-surface/50">
              <h3 className="font-semibold text-foreground">Enterprise Pilot Program</h3>
              <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
                For universities with over 2,000 enrolled students, we provide on-site smart-board integration, local
                whisper deployment options, and faculty training workshops.
              </p>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
