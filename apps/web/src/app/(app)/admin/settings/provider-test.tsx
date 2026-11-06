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
      <Button
        variant="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await testProvidersAction();
            if (r.ok) setChecks(r.checks);
            else toast.error(r.error);
          } catch (err) {
            toast.error((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="animate-spin" /> : <FlaskConical />} Test connections
      </Button>
      {checks && (
        <ul className="mt-4 grid gap-2">
          {checks.map((c) => (
            <li key={c.name} className={cn("rounded-lg border p-3 text-sm", !c.ok ? "border-destructive/40 bg-destructive/5" : c.mock ? "border-warning/40 bg-warning/8" : "border-success/40 bg-success/6")}>
              <div className="flex items-center gap-2">
                {!c.ok ? <XCircle className="size-4 text-destructive" /> : c.mock ? <TriangleAlert className="size-4 text-warning-foreground dark:text-warning" /> : <CheckCircle2 className="size-4 text-success" />}
                <span className="font-medium">{c.name}</span>
                <span className="ml-auto font-mono text-xs text-muted-foreground">{c.provider}{c.latencyMs != null ? ` · ${c.latencyMs} ms` : ""}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{c.detail}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
