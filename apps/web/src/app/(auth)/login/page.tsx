import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in — LectureLens" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">Sign in with your institution account.</p>
      <Suspense>
        <LoginFormWithParams searchParams={searchParams} />
      </Suspense>
      {process.env.NODE_ENV !== "production" && (
        <div className="mt-8 rounded-xl border border-dashed p-4 text-xs text-muted-foreground">
          <p className="mb-2 font-medium text-foreground">Development accounts (from seed data)</p>
          <ul className="space-y-1 font-mono">
            <li>admin@lecturelens.dev</li>
            <li>priya.sharma@lecturelens.dev <span className="font-sans">(faculty)</span></li>
            <li>aarav.patel@lecturelens.dev <span className="font-sans">(student)</span></li>
          </ul>
          <p className="mt-2">
            Password: <span className="font-mono text-foreground">Lecture123!</span>
          </p>
        </div>
      )}
    </div>
  );
}

async function LoginFormWithParams({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  const errorMsg = typeof sp.message === "string" ? sp.message : typeof sp.error === "string" ? sp.error : null;
  return <LoginForm next={next} urlError={errorMsg} />;
}
