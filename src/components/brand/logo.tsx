import Link from "next/link";
import { cn } from "cn";
import { brand } from "@/lib/brand";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8", className)}>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      {/* lens ring */}
      <circle cx="14.5" cy="14.5" r="7" fill="none" strokeWidth="2.4" className="stroke-primary-foreground" />
      <path d="M19.8 19.8 24.5 24.5" strokeWidth="2.6" strokeLinecap="round" className="stroke-primary-foreground" />
      {/* handwriting stroke */}
      <path
        d="M10.6 15.6c1.1-2.3 2.2-2.4 2.8-.7.5 1.5 1.4 1.5 2.3-.4.6-1.2 1.4-1.6 2.2-.8"
        fill="none"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-primary-foreground/90"
      />
    </svg>
  );
}

export function Logo({ href = "/", className, compact }: { href?: string; className?: string; compact?: boolean }) {
  return (
    <Link href={href} className={cn("flex items-center gap-2.5 font-semibold tracking-tight", className)}>
      <LogoMark />
      {!compact && <span className="text-[1.05rem]">{brand.name}</span>}
    </Link>
  );
}
