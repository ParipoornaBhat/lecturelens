import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { buttonVariants } from "@/components/ui/button";
import { brand } from "@/lib/brand";
import { cn } from "cn";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link href="/" className="flex items-center gap-2">
            <Logo />
          </Link>

          <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
            <Link href="/#how" className="transition hover:text-foreground">
              How it works
            </Link>
            <Link href="/#features" className="transition hover:text-foreground">
              Features
            </Link>
            <Link href="/#teachers" className="transition hover:text-foreground">
              For Teachers
            </Link>
            <Link href="/#students" className="transition hover:text-foreground">
              For Students
            </Link>
            <Link href="/pricing" className="transition hover:text-foreground font-medium">
              Pricing
            </Link>
            <Link href="/contact" className="transition hover:text-foreground">
              Contact
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              Sign in
            </Link>
            <Link
              href="/signup"
              className={cn(
                buttonVariants({ size: "sm" }),
                "h-9 px-4 font-semibold shadow-xs",
              )}
            >
              Start Free Trial <ArrowRight className="ml-1 size-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">{children}</main>

      {/* Footer */}
      <footer className="border-t border-border bg-surface/40">
        <div className="mx-auto max-w-6xl px-5 py-14">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <Logo />
              <p className="mt-4 max-w-sm text-sm text-muted-foreground leading-relaxed">
                LectureLens enables teachers to capture live lectures, smart boards, and slides with AI-generated notes
                and quizzes — held behind an educator review gate before publishing to students.
              </p>
              <div className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
                <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>Ready for Next.js 16 · WCAG AA Compliant</span>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">Product</h4>
              <ul className="mt-3.5 space-y-2.5 text-sm text-muted-foreground">
                <li>
                  <Link href="/#features" className="hover:text-foreground">
                    Classroom Features
                  </Link>
                </li>
                <li>
                  <Link href="/#how" className="hover:text-foreground">
                    Four-Step Workflow
                  </Link>
                </li>
                <li>
                  <Link href="/pricing" className="hover:text-foreground font-medium text-foreground">
                    Pricing & Plans
                  </Link>
                </li>
                <li>
                  <Link href="/#security" className="hover:text-foreground">
                    Security & Privacy
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">Solutions</h4>
              <ul className="mt-3.5 space-y-2.5 text-sm text-muted-foreground">
                <li>
                  <Link href="/#teachers" className="hover:text-foreground">
                    For Faculty & HoDs
                  </Link>
                </li>
                <li>
                  <Link href="/#students" className="hover:text-foreground">
                    For Enrolled Students
                  </Link>
                </li>
                <li>
                  <Link href="/pricing" className="hover:text-foreground">
                    Department Pro Trial
                  </Link>
                </li>
                <li>
                  <Link href="/contact" className="hover:text-foreground">
                    Campus Enterprise
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">Institution & Legal</h4>
              <ul className="mt-3.5 space-y-2.5 text-sm text-muted-foreground">
                <li>
                  <Link href="/terms" className="hover:text-foreground">
                    Terms of Service
                  </Link>
                </li>
                <li>
                  <Link href="/privacy" className="hover:text-foreground">
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link href="/contact" className="hover:text-foreground">
                    Contact Sales
                  </Link>
                </li>
                <li>
                  <Link href="/signup" className="hover:text-foreground font-medium text-primary">
                    14-Day Free Trial
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-border pt-8 text-xs text-muted-foreground sm:flex-row">
            <p>© {new Date().getFullYear()} {brand.name}. All rights reserved.</p>
            <p className="flex items-center gap-4">
              <Link href="/privacy" className="hover:underline">Privacy</Link>
              <Link href="/terms" className="hover:underline">Terms</Link>
              <Link href="/contact" className="hover:underline">Contact</Link>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
