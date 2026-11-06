"use client";

import { cn } from "cn";
import { CheckCircle2, FlaskConical, Loader2, TriangleAlert, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { testProvidersAction, type ProviderCheck } from "@/server/actions/ai";

export function ProviderTest() {
  const [checks, setChecks] = useState<ProviderCheck[] | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div>
      <div className="flex items-center gap-3">
        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await testProvidersAction();
              if (r.ok) {
                setChecks(r.checks);
                const passed = r.checks.filter((c) => c.ok).length;
                toast.success(`Tested ${r.checks.length} providers (${passed} healthy).`);
              } else {
                toast.error(r.error);
              }
            } catch (err) {
              toast.error((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <Loader2 className="animate-spin" /> : <FlaskConical />} Test providers
        </Button>
        {checks && (
          <span className="text-xs text-muted-foreground">
            {checks.filter((c) => c.ok && !c.mock).length} live · {checks.filter((c) => c.mock).length} offline/mock · {checks.filter((c) => !c.ok).length} failing
          </span>
        )}
      </div>

      {checks && (
        <ul className="mt-4 grid gap-2">
          {checks.map((c) => (
            <li
              key={c.name}
              className={cn(
                "rounded-lg border p-3 text-sm transition-colors",
                !c.ok
                  ? "border-destructive/40 bg-destructive/5 text-destructive-foreground"
                  : c.mock
                    ? "border-warning/40 bg-warning/8 text-foreground"
                    : "border-success/40 bg-success/6 text-foreground",
              )}
            >
              <div className="flex items-center gap-2">
                {!c.ok ? (
                  <XCircle className="size-4 shrink-0 text-destructive" />
                ) : c.mock ? (
                  <TriangleAlert className="size-4 shrink-0 text-warning-foreground dark:text-warning" />
                ) : (
                  <CheckCircle2 className="size-4 shrink-0 text-success" />
                )}
                <span className="font-medium">{c.name}</span>
                <div className="ml-auto flex items-center gap-2">
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    Key: {c.keyPresent ? "Configured" : "None"}
                  </span>
                  {c.activeOrder != null && (
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                      Order: #{c.activeOrder}
                    </span>
                  )}
                  {c.cooldownActive && (
                    <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                      Cooldown ({c.cooldownSeconds}s)
                    </span>
                  )}
                  <span className="font-mono text-xs text-muted-foreground">
                    {c.provider}
                    {c.latencyMs != null ? ` · ${c.latencyMs} ms` : ""}
                  </span>
                </div>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{c.detail}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
