"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, Download, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  cancelSubscriptionAction,
  resumeSubscriptionAction,
  simulatePaymentAction,
  startCheckoutAction,
  updateBillingDetailsAction,
} from "./billing-actions";

export function PlanCheckoutButton({
  planKey,
  planName,
  priceInrPaise,
  isCurrent,
}: {
  planKey: string;
  planName: string;
  priceInrPaise: number;
  isCurrent: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [checkoutData, setCheckoutData] = useState<{ subscriptionId: string; [key: string]: unknown } | null>(null);

  const baseInr = (priceInrPaise / 100).toLocaleString("en-IN");
  const gstInr = Math.round((priceInrPaise * 0.18) / 100).toLocaleString("en-IN");
  const totalInr = Math.round((priceInrPaise * 1.18) / 100).toLocaleString("en-IN");

  const handleOpenCheckout = () => {
    startTransition(async () => {
      const res = await startCheckoutAction(planKey);
      if (!res.ok) {
        toast.error(res.error || "Failed to start checkout");
        return;
      }
      setCheckoutData(res.data ?? null);
      setOpen(true);
    });
  };

  const handleConfirmPayment = () => {
    if (!checkoutData) return;
    startTransition(async () => {
      const res = await simulatePaymentAction(checkoutData.subscriptionId, planKey);
      if (res.ok) {
        toast.success(res.message || "Subscription activated successfully!");
        setOpen(false);
      } else {
        toast.error(res.error || "Failed to process payment");
      }
    });
  };

  if (isCurrent) {
    return (
      <Button variant="outline" disabled className="w-full">
        <Check className="mr-2 size-4" /> Current plan
      </Button>
    );
  }

  return (
    <>
      <Button
        onClick={handleOpenCheckout}
        disabled={isPending}
        className={planKey === "pro" ? "w-full bg-primary font-medium" : "w-full"}
        variant={planKey === "campus" ? "default" : "default"}
      >
        {isPending ? (
          <>
            <Loader2 className="mr-2 size-4 animate-spin" /> Preparing...
          </>
        ) : (
          `Upgrade to ${planName}`
        )}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="size-5 text-primary" />
              Subscribe to {planName}
            </DialogTitle>
            <DialogDescription>
              Review your subscription plan details and itemized 18% GST calculation before completing checkout.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="rounded-lg border bg-muted/30 p-4 text-sm space-y-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{planName} (Monthly Base)</span>
                <span className="font-medium">₹{baseInr}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">GST (18% Goods & Services Tax)</span>
                <span className="font-medium">₹{gstInr}</span>
              </div>
              <div className="border-t pt-2 flex justify-between text-base font-semibold">
                <span>Total Amount</span>
                <span className="text-primary">₹{totalInr} / month</span>
              </div>
            </div>

            <div className="rounded-lg bg-primary/5 border border-primary/20 p-3 text-xs text-muted-foreground flex gap-2.5">
              <ShieldCheck className="size-4 shrink-0 text-primary mt-0.5" />
              <span>
                Razorpay Checkout secured. An official GST tax invoice will be generated and downloadable immediately upon confirmation.
              </span>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button onClick={handleConfirmPayment} disabled={isPending}>
              {isPending ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" /> Processing...
                </>
              ) : (
                `Confirm & Pay ₹${totalInr}`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function SubscriptionControls({
  cancelAtPeriodEnd,
  status,
}: {
  cancelAtPeriodEnd: boolean;
  status: string;
}) {
  const [isPending, startTransition] = useTransition();

  const handleCancel = () => {
    if (!confirm("Are you sure you want to cancel your subscription at the end of the billing period?")) {
      return;
    }
    startTransition(async () => {
      const res = await cancelSubscriptionAction();
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.error(res.error);
      }
    });
  };

  const handleResume = () => {
    startTransition(async () => {
      const res = await resumeSubscriptionAction();
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.error(res.error);
      }
    });
  };

  if (status !== "active") return null;

  if (cancelAtPeriodEnd) {
    return (
      <div className="flex items-center gap-3">
        <Badge variant="outline" className="text-warning-foreground border-warning/40 bg-warning/10">
          Cancels at period end
        </Badge>
        <Button size="sm" variant="outline" onClick={handleResume} disabled={isPending}>
          {isPending ? <Loader2 className="size-4 animate-spin" /> : "Resume subscription"}
        </Button>
      </div>
    );
  }

  return (
    <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={handleCancel} disabled={isPending}>
      {isPending ? <Loader2 className="size-4 animate-spin" /> : "Cancel subscription"}
    </Button>
  );
}

export function GstDetailsForm({
  initialGstin,
  initialAddress,
}: {
  initialGstin?: string | null;
  initialAddress?: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
  } | null;
}) {
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await updateBillingDetailsAction(null, formData);
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.error(res.error);
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="gstin">GSTIN (Goods and Services Tax ID)</Label>
            <span className="text-xs text-muted-foreground">e.g. 29AABCU9603R1ZM</span>
          </div>
          <Input
            id="gstin"
            name="gstin"
            defaultValue={initialGstin || ""}
            placeholder="15-digit GSTIN (optional for colleges/tax exemption)"
            maxLength={15}
            className="uppercase font-mono"
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="line1">Address line 1</Label>
          <Input
            id="line1"
            name="line1"
            defaultValue={initialAddress?.line1 || ""}
            placeholder="College campus, department or street"
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="line2">Address line 2</Label>
          <Input
            id="line2"
            name="line2"
            defaultValue={initialAddress?.line2 || ""}
            placeholder="Building, landmark or suite"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="city">City</Label>
          <Input id="city" name="city" defaultValue={initialAddress?.city || ""} placeholder="City / Town" />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="state">State / Province</Label>
          <Input id="state" name="state" defaultValue={initialAddress?.state || ""} placeholder="e.g. Karnataka" />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="postalCode">Postal / PIN code</Label>
          <Input
            id="postalCode"
            name="postalCode"
            defaultValue={initialAddress?.postalCode || ""}
            placeholder="e.g. 560001"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="country">Country</Label>
          <Input id="country" name="country" defaultValue={initialAddress?.country || "India"} />
        </div>
      </div>

      <div className="pt-2 flex justify-end">
        <Button type="submit" disabled={isPending}>
          {isPending ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" /> Saving...
            </>
          ) : (
            "Save billing details"
          )}
        </Button>
      </div>
    </form>
  );
}

export function InvoiceRowActions({ invoiceId }: { invoiceId: string }) {
  return (
    <a
      href={`/admin/billing/invoice/${invoiceId}`}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonVariants({ variant: "ghost", size: "sm" })}
    >
      <Download className="mr-1.5 size-3.5" /> PDF
    </a>
  );
}
