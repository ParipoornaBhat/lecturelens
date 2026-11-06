import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function AccessDenied() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
        <ShieldAlert className="size-6" />
      </span>
      <h1 className="mt-5 text-xl font-semibold">You don&apos;t have access to that page</h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        Your role doesn&apos;t include this area. If you think this is a mistake, ask your institution administrator.
      </p>
      <Link href="/dashboard" className={buttonVariants({ className: "mt-6" })}>
        Go to my dashboard
      </Link>
    </div>
  );
}
