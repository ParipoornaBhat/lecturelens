"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CalendarPlus, Loader2, PauseCircle, PlayCircle, ShieldCheck, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  extendTrialAction,
  impersonateAdminAction,
  updatePlanAction,
  updateStatusAction,
} from "./platform-actions";

export function ImpersonateTenantButton({
  adminUserId,
  adminName,
  adminEmail,
}: {
  adminUserId: string;
  adminName?: string | null;
  adminEmail: string;
}) {
  const [isPending, startTransition] = useTransition();

  const handleImpersonate = () => {
    startTransition(async () => {
      const res = await impersonateAdminAction(adminUserId);
      if (res && !res.ok) {
        toast.error(res.error || "Failed to start view as session");
      }
    });
  };

  return (
    <Button
      size="sm"
      variant="outline"
      onClick={handleImpersonate}
      disabled={isPending}
      className="gap-1.5"
    >
      {isPending ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : (
        <UserCheck className="size-3.5 text-primary" />
      )}
      <span>View as {adminName || adminEmail.split("@")[0]}</span>
    </Button>
  );
}

export function ExtendTrialDialog({
  institutionId,
  institutionName,
}: {
  institutionId: string;
  institutionName: string;
}) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState("14");
  const [isPending, startTransition] = useTransition();

  const handleExtend = () => {
    startTransition(async () => {
      const res = await extendTrialAction(institutionId, Number(days));
      if (res.ok) {
        toast.success(res.message);
        setOpen(false);
      } else {
        toast.error(res.error);
      }
    });
  };

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} className="gap-1.5">
        <CalendarPlus className="size-3.5" /> Extend trial
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Extend trial for {institutionName}</DialogTitle>
            <DialogDescription>
              Grant additional trial days to allow testing of AI features and multi-class setups.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4 space-y-3">
            <label className="text-sm font-medium">Extension duration</label>
            <Select value={days} onValueChange={(val) => { if (val) setDays(val); }}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">+7 Days</SelectItem>
                <SelectItem value="14">+14 Days (Two weeks)</SelectItem>
                <SelectItem value="30">+30 Days (One month)</SelectItem>
                <SelectItem value="60">+60 Days (Two months)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button onClick={handleExtend} disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin mr-2" /> : null}
              Confirm extension
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ChangePlanDialog({
  institutionId,
  currentPlan,
}: {
  institutionId: string;
  currentPlan: string;
}) {
  const [open, setOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState(currentPlan);
  const [isPending, startTransition] = useTransition();

  const handleChangePlan = () => {
    startTransition(async () => {
      const res = await updatePlanAction(institutionId, selectedPlan as "free" | "pro" | "campus");
      if (res.ok) {
        toast.success(res.message);
        setOpen(false);
      } else {
        toast.error(res.error);
      }
    });
  };

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Change plan
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change tenant plan</DialogTitle>
            <DialogDescription>
              Adjust seat allocation, AI audio minutes, and feature limits directly.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4 space-y-3">
            <label className="text-sm font-medium">Select plan</label>
            <Select value={selectedPlan} onValueChange={(val) => { if (val) setSelectedPlan(val); }}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="free">Free Trial (15 seats, 2 hrs audio)</SelectItem>
                <SelectItem value="pro">Department Pro (150 seats, 30 hrs audio)</SelectItem>
                <SelectItem value="campus">Campus Enterprise (1,500 seats, 250 hrs audio)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button onClick={handleChangePlan} disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin mr-2" /> : null}
              Save plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function TenantStatusControl({
  institutionId,
  currentStatus,
}: {
  institutionId: string;
  currentStatus: string;
}) {
  const [isPending, startTransition] = useTransition();

  const handleToggle = (targetStatus: "active" | "suspended") => {
    startTransition(async () => {
      const res = await updateStatusAction(institutionId, targetStatus);
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.error(res.error);
      }
    });
  };

  if (currentStatus === "suspended") {
    return (
      <Button
        size="sm"
        variant="outline"
        className="text-success border-success/30 hover:bg-success/10 gap-1.5"
        onClick={() => handleToggle("active")}
        disabled={isPending}
      >
        <PlayCircle className="size-3.5" /> Resume tenant
      </Button>
    );
  }

  return (
    <Button
      size="sm"
      variant="ghost"
      className="text-destructive hover:bg-destructive/10 gap-1.5"
      onClick={() => handleToggle("suspended")}
      disabled={isPending}
    >
      <PauseCircle className="size-3.5" /> Suspend tenant
    </Button>
  );
}
