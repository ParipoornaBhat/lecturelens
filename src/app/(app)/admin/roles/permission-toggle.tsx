"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { toggleRolePermissionAction } from "@/server/actions/admin";

export function PermissionToggle({ roleKey, permission, enabled, locked }: { roleKey: string; permission: string; enabled: boolean; locked: boolean }) {
  const [, start] = useTransition();
  const [value, setValue] = useOptimistic(enabled);
  return (
    <Switch
      checked={value}
      disabled={locked}
      aria-label={`${permission} for ${roleKey}`}
      onCheckedChange={(next) =>
        start(async () => {
          setValue(next);
          const r = await toggleRolePermissionAction(roleKey, permission, next);
          if (!r.ok) toast.error(r.error);
        })
      }
    />
  );
}
