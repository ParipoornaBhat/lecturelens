import { redirect } from "next/navigation";
import { Building2, LogOut } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { getCurrentUser } from "@/lib/auth/session";
import { logoutAction } from "@/server/actions/auth";

export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?next=/onboarding");
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border/80 bg-background/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-6">
          <div className="flex items-center gap-4">
            <Logo />
            <div className="h-4 w-px bg-border" />
            <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Institution Onboarding
            </span>
          </div>

          <div className="flex items-center gap-4">
            <form
              action={async () => {
                "use server";
                await logoutAction();
              }}
            >
              <button
                type="submit"
                className="flex items-center gap-1.5 text-xs text-muted-foreground transition hover:text-foreground"
              >
                <LogOut className="size-3.5" />
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="px-5 pt-8">{children}</main>
    </div>
  );
}
