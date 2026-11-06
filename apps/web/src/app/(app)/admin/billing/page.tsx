import { Suspense } from "react";
import { Check, Clock, HardDrive, Mic, ShieldAlert, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, PageSkeleton, SectionCard } from "@/components/layout/page";
import { requirePagePermission } from "@/server/authz";
import { getInstitutionLimitsAndUsage } from "@lecturelens/core/services/limits";
import { getInstitutionSubscription, listInvoices, listPlans } from "@lecturelens/core/services/billing";
import { GstDetailsForm, InvoiceRowActions, PlanCheckoutButton, SubscriptionControls } from "./billing-client";

export default function BillingPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BillingDashboard />
    </Suspense>
  );
}

async function BillingDashboard() {
  const user = await requirePagePermission("billing.manage");

  const [usageData, plansList, subscription, invoicesList] = await Promise.all([
    getInstitutionLimitsAndUsage(user.institutionId),
    listPlans(),
    getInstitutionSubscription(user.institutionId),
    listInvoices(user.institutionId),
  ]);

  const { institution, plan, meters } = usageData;

  const statusTone =
    institution.status === "active"
      ? "default"
      : institution.status === "trial"
        ? "secondary"
        : institution.status === "past_due"
          ? "destructive"
          : "outline";

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Administration"
        title="Billing & subscription"
        description="Monitor usage limits, manage subscription plans, update tax & GST information, and download official invoices."
      />

      {/* 1. Current Plan & Status Header */}
      <div className="grid gap-6 md:grid-cols-3">
        <Card className="md:col-span-2">
          <CardHeader className="flex flex-row items-start justify-between pb-2">
            <div>
              <div className="flex items-center gap-2.5">
                <CardTitle className="text-xl font-bold">{plan.name}</CardTitle>
                <Badge variant={statusTone as "default" | "secondary" | "destructive" | "outline"} className="capitalize">
                  {institution.status === "trial" ? "Free Trial" : institution.status}
                </Badge>
              </div>
              <CardDescription className="mt-1">
                {institution.isTrial
                  ? institution.isTrialExpired
                    ? "Trial expired. Upgrade below to keep using AI features and adding students."
                    : `${institution.daysLeftInTrial} days remaining in trial period.`
                  : subscription?.currentPeriodEnd
                    ? `Current billing period ends ${new Date(subscription.currentPeriodEnd).toLocaleDateString("en-IN", { month: "short", day: "numeric", year: "numeric" })}.`
                    : "Active monthly subscription."}
              </CardDescription>
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold">
                {plan.priceInrPaise > 0 ? `₹${(plan.priceInrPaise / 100).toLocaleString("en-IN")}` : "Free"}
              </div>
              <div className="text-xs text-muted-foreground">+ 18% GST / month</div>
            </div>
          </CardHeader>
          <CardContent className="pt-2">
            <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4">
              <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Clock className="size-3.5" />
                <span>Next billing cycle auto-renews via Razorpay</span>
              </div>
              <SubscriptionControls
                status={institution.status}
                cancelAtPeriodEnd={subscription?.cancelAtPeriodEnd ?? false}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-medium flex items-center gap-2">
              <ShieldAlert className="size-4 text-primary" /> Indian GST Info
            </CardTitle>
            <CardDescription className="text-xs">
              Goods & Services Tax compliance
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-muted-foreground">
            <div className="flex justify-between py-1 border-b">
              <span>GSTIN:</span>
              <span className="font-mono font-medium text-foreground">{institution.gstin || "Not provided"}</span>
            </div>
            <div className="flex justify-between py-1 border-b">
              <span>Standard Tax Rate:</span>
              <span className="font-medium text-foreground">18% GST (SAC 998434)</span>
            </div>
            <p className="pt-1 text-[11px] leading-relaxed">
              Invoices itemize CGST (9%) & SGST (9%) or IGST (18%) with valid input tax credit (ITC) for registered colleges.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* 2. Usage Meters */}
      <SectionCard
        title="Usage limits & meters"
        description="Current month counters against your plan's maximum capacity. Meters reset on the 1st of each month."
      >
        <div className="grid gap-6 md:grid-cols-3">
          {/* Seats */}
          <div className="rounded-xl border p-4 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2 font-medium">
                <Users className="size-4 text-muted-foreground" />
                <span>Active seats</span>
              </div>
              <span className="text-xs font-semibold">{meters.seats.percentage}%</span>
            </div>
            <Progress value={meters.seats.percentage} className="h-2" />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{meters.seats.current} users enrolled</span>
              <span>Limit: {meters.seats.limit}</span>
            </div>
          </div>

          {/* AI Minutes */}
          <div className="rounded-xl border p-4 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2 font-medium">
                <Mic className="size-4 text-muted-foreground" />
                <span>AI transcription</span>
              </div>
              <span className="text-xs font-semibold">{meters.aiMinutes.percentage}%</span>
            </div>
            <Progress value={meters.aiMinutes.percentage} className="h-2" />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{meters.aiMinutes.current} mins used</span>
              <span>Limit: {meters.aiMinutes.limit} mins/mo</span>
            </div>
          </div>

          {/* Storage */}
          <div className="rounded-xl border p-4 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2 font-medium">
                <HardDrive className="size-4 text-muted-foreground" />
                <span>Storage used</span>
              </div>
              <span className="text-xs font-semibold">{meters.storage.percentage}%</span>
            </div>
            <Progress value={meters.storage.percentage} className="h-2" />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{meters.storage.currentFormatted}</span>
              <span>Limit: {meters.storage.limitFormatted}</span>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* 3. Plan Comparison */}
      <div>
        <div className="mb-4">
          <h2 className="text-lg font-semibold tracking-tight">Available plans</h2>
          <p className="text-sm text-muted-foreground">
            Scale your department or campus with automatic transcription, OCR, and FSRS study aids.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {plansList.map((p) => {
            const isCurrent = p.key === institution.plan;
            const isPro = p.key === "pro";

            return (
              <Card
                key={p.key}
                className={`flex flex-col justify-between relative ${isPro ? "border-primary shadow-sm" : ""}`}
              >
                {isPro && (
                  <Badge className="absolute -top-2.5 right-4 bg-primary text-primary-foreground text-[10px]">
                    Recommended
                  </Badge>
                )}
                <CardHeader>
                  <CardTitle className="text-lg">{p.name}</CardTitle>
                  <div className="mt-2 flex items-baseline gap-1">
                    <span className="text-3xl font-bold">
                      {p.priceInrPaise > 0 ? `₹${(p.priceInrPaise / 100).toLocaleString("en-IN")}` : "Free"}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {p.priceInrPaise > 0 ? "/ month (+18% GST)" : "forever"}
                    </span>
                  </div>
                  <CardDescription className="text-xs mt-2">
                    {p.seatLimit} seats · {Math.round(p.aiMinutesLimit / 60)} hours audio/mo
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-2.5 text-xs flex-1">
                  {(p.features as string[])?.map((feat, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <Check className="size-3.5 text-primary shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </div>
                  ))}
                </CardContent>

                <CardFooter className="pt-4 border-t">
                  <PlanCheckoutButton
                    planKey={p.key}
                    planName={p.name}
                    priceInrPaise={p.priceInrPaise}
                    isCurrent={isCurrent}
                  />
                </CardFooter>
              </Card>
            );
          })}
        </div>
      </div>

      {/* 4. Billing Details & Invoices Grid */}
      <div className="grid gap-8 lg:grid-cols-2">
        {/* GST & Billing Details */}
        <SectionCard
          title="Tax & billing details"
          description="Update your institution's legal address and GSTIN for compliance on all issued invoices."
        >
          <GstDetailsForm
            initialGstin={institution.gstin}
            initialAddress={institution.billingAddress}
          />
        </SectionCard>

        {/* Invoices History */}
        <SectionCard
          title="Invoices & receipts"
          description="Download PDF tax receipts itemizing 18% GST for your institution accounts department."
        >
          {invoicesList.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No invoices generated yet. Invoices appear here automatically after subscription payments.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Receipt</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoicesList.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell className="text-xs text-muted-foreground">
                        {new Date(inv.issuedAt).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </TableCell>
                      <TableCell className="text-xs font-medium">
                        ₹{(inv.amountPaise / 100).toFixed(2)}
                        <span className="block text-[10px] text-muted-foreground">
                          incl. ₹{((inv.gstPaise || 0) / 100).toFixed(2)} GST
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px] capitalize">
                          {inv.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <InvoiceRowActions invoiceId={inv.id} />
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
