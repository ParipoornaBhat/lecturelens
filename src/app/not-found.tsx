import { Compass } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <Compass className="size-6" />
      </span>
      <h1 className="mt-5 text-xl font-semibold">We couldn&apos;t find that</h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        The page doesn&apos;t exist, or you don&apos;t have access to it.
      </p>
      <Link href="/dashboard" className={buttonVariants({ className: "mt-6" })}>
        Back to dashboard
      </Link>
    </div>
  );
}
