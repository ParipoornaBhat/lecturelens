import { CheckCircle2 } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { brand } from "@/lib/brand";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-primary p-12 text-primary-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="bg-grid absolute inset-0 opacity-15" />
        <div className="absolute -right-24 -bottom-24 size-96 rounded-full bg-white/10 blur-3xl" />
        <Logo className="relative [&_rect]:fill-white [&_circle]:stroke-primary [&_path]:stroke-primary" />
        <div className="relative max-w-md">
          <h2 className="text-3xl leading-tight font-semibold tracking-tight">{brand.tagline}</h2>
          <ul className="mt-8 space-y-3 text-primary-foreground/85">
            {[
              "Live transcript alongside a real smart board",
              "Slides, speech and handwriting on one timeline",
              "Notes and quizzes you approve before students see them",
            ].map((t) => (
              <li key={t} className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-primary-foreground/60">Secure institutional sign-in</p>
      </aside>
      <main className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm">
          <Logo className="mb-10 lg:hidden" />
          {children}
        </div>
      </main>
    </div>
  );
}
