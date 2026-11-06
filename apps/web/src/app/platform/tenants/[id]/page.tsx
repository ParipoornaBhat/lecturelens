import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, Calendar, CreditCard, HardDrive, Mic, Shield, UserCheck, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, PageSkeleton, SectionCard, StatCard } from "@/components/layout/page";
import { requirePagePermission } from "@/server/authz";
import { formatBytes } from "@/lib/format";
import { getPlatformTenantDetail } from "@lecturelens/core/services/platform";
import {
  ChangePlanDialog,
  ExtendTrialDialog,
  ImpersonateTenantButton,
  TenantStatusControl,
} from "../../platform-client";

export default async function PlatformTenantDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TenantDetailContent params={params} />
    </Suspense>
  );
}

async function TenantDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePagePermission("platform.admin");
  const { id } = await params;

  let data;
  try {
    data = await getPlatformTenantDetail(id);
  } catch {
    notFound();
  }

  const { institution: inst, plan, subscription, invoices: invList, usage, seatsUsed, admins } = data;

  const audioMinutes = Math.ceil((usage?.audioSeconds ?? 0) / 60);

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-2">
        <Link
          href="/platform"
          className={buttonVariants({
            variant: "ghost",
            size: "sm",
            className: "gap-1.5 text-muted-foreground",
          })}
        >
          <ArrowLeft className="size-4" /> Back to platform console
        </Link>
      </div>

      <PageHeader
        eyebrow="Tenant Detail"
        title={
          <div className="flex flex-wrap items-center gap-3">
            <span>{inst.name}</span>
            <Badge variant="outline" className="font-mono text-xs">
              {inst.slug}
            </Badge>
            <Badge
              variant={
                inst.status === "active"
                  ? "default"
                  : inst.status === "trial"
                    ? "secondary"
                    : inst.status === "suspended"
                      ? "destructive"
                      : "outline"
              }
              className="capitalize"
            >
              {inst.status}
            </Badge>
          </div>
        }
        description={`Registered on ${new Date(inst.createdAt).toLocaleDateString("en-IN", { month: "long", day: "numeric", year: "numeric" })} · Timezone: ${inst.timezone}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ExtendTrialDialog institutionId={inst.id} institutionName={inst.name} />
            <ChangePlanDialog institutionId={inst.id} currentPlan={inst.plan} />
            <TenantStatusControl institutionId={inst.id} currentStatus={inst.status} />
          </div>
        }
      />

      {/* Impersonation Banner / Actions */}
      <Card className="border-primary/20 bg-primary/5">
        <CardHeader className="py-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <UserCheck className="size-4 text-primary" /> View tenant portal as administrator
              </CardTitle>
              <CardDescription className="text-xs">
                Launch a read-only support session inside this institution&apos;s admin workspace.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {admins.length === 0 ? (
                <span className="text-xs text-muted-foreground">No active admins found</span>
              ) : (
                admins.map((adm) => (
                  <ImpersonateTenantButton
                    key={adm.id}
                    adminUserId={adm.id}
                    adminName={adm.displayName}
                    adminEmail={adm.email}
                  />
                ))
              )}
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* Metrics Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Active plan"
          value={plan?.name ?? inst.plan}
          hint={inst.plan === "campus" ? "₹19,999/mo" : inst.plan === "pro" ? "₹4,999/mo" : "Free Trial"}
          icon={CreditCard}
        />
        <StatCard
          label="Enrolled seats"
          value={`${seatsUsed} / ${inst.seatLimit}`}
          hint={`${Math.round((seatsUsed / Math.max(1, inst.seatLimit)) * 100)}% capacity`}
          icon={Users}
        />
        <StatCard
          label="AI Audio (Month)"
          value={`${audioMinutes} / ${inst.aiMinutesLimit}m`}
          hint={`${Math.round((audioMinutes / Math.max(1, inst.aiMinutesLimit)) * 100)}% transcribed`}
          icon={Mic}
        />
        <StatCard
          label="Trial status"
          value={inst.status === "trial" ? "In trial" : inst.status}
          hint={
            inst.trialEndsAt
              ? `Ends ${new Date(inst.trialEndsAt).toLocaleDateString("en-IN", { month: "short", day: "numeric" })}`
              : "No trial deadline"
          }
          icon={Calendar}
        />
      </div>

      {/* Tenant Details & Invoices Grid */}
      <div className="grid gap-8 lg:grid-cols-2">
        {/* Compliance & Organization info */}
        <SectionCard title="Organization & GST details" description="Legal information submitted by institution administrator.">
          <dl className="grid gap-3 text-sm">
            <div className="flex justify-between border-b pb-2">
              <dt className="text-muted-foreground">Legal name</dt>
              <dd className="font-medium">{inst.name}</dd>
            </div>
            <div className="flex justify-between border-b pb-2">
              <dt className="text-muted-foreground">Institution slug</dt>
              <dd className="font-mono text-xs">{inst.slug}</dd>
            </div>
            <div className="flex justify-between border-b pb-2">
              <dt className="text-muted-foreground">GSTIN</dt>
              <dd className="font-mono font-medium">{inst.gstin || "Not provided (Exempt / Unregistered)"}</dd>
            </div>
            <div className="flex justify-between border-b pb-2">
              <dt className="text-muted-foreground">Billing address</dt>
              <dd className="text-right text-xs max-w-xs">
                {inst.billingAddress?.line1 ? (
                  <>
                    <div>{inst.billingAddress.line1}</div>
                    {inst.billingAddress.line2 && <div>{inst.billingAddress.line2}</div>}
                    <div>
                      {inst.billingAddress.city}, {inst.billingAddress.state} {inst.billingAddress.postalCode}
                    </div>
                  </>
                ) : (
                  "Address on file"
                )}
              </dd>
            </div>
            <div className="flex justify-between border-b pb-2">
              <dt className="text-muted-foreground">Storage usage</dt>
              <dd className="font-medium">{formatBytes(usage?.storageBytes ?? 0)}</dd>
            </div>
            <div className="flex justify-between pt-1">
              <dt className="text-muted-foreground">Subscription ID</dt>
              <dd className="font-mono text-xs text-muted-foreground">
                {subscription?.razorpaySubscriptionId || "None / Direct"}
              </dd>
            </div>
          </dl>
        </SectionCard>

        {/* Invoices List */}
        <SectionCard title="Invoices & payment records" description="Past invoices and tax receipts generated for this tenant.">
          {invList.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No invoices recorded for this institution.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Issued</TableHead>
                    <TableHead>Amount (INR)</TableHead>
                    <TableHead>GST</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invList.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell className="text-xs text-muted-foreground">
                        {new Date(inv.issuedAt).toLocaleDateString("en-IN", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </TableCell>
                      <TableCell className="text-xs font-semibold">
                        ₹{(inv.amountPaise / 100).toFixed(2)}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        ₹{((inv.gstPaise || 0) / 100).toFixed(2)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px] capitalize">
                          {inv.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
