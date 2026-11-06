import { Suspense } from "react";
import Link from "next/link";
import { Building2, IndianRupee, Mail, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader, PageSkeleton, StatCard } from "@/components/layout/page";
import { requirePagePermission } from "@/server/authz";
import { listPlatformContactLeads, listTenantsWithMetrics } from "@lecturelens/core/services/platform";

export default function PlatformConsolePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PlatformDashboard />
    </Suspense>
  );
}

async function PlatformDashboard() {
  await requirePagePermission("platform.admin");

  const [{ metrics, tenants }, leads] = await Promise.all([
    listTenantsWithMetrics(),
    listPlatformContactLeads(),
  ]);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Platform Operations"
        title="Tenant & fleet console"
        description="Monitor multi-tenant institutions, track Monthly Recurring Revenue (MRR), configure plans and review incoming demo leads."
      />

      {/* Overview StatCards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total tenants"
          value={metrics.totalTenants}
          hint={`${metrics.activeTenants} active · ${metrics.trialTenants} trialing`}
          icon={Building2}
        />
        <StatCard
          label="Monthly recurring revenue"
          value={`₹${metrics.totalMrrInr.toLocaleString("en-IN")}`}
          hint="From active paid subscriptions"
          icon={IndianRupee}
          tone="primary"
        />
        <StatCard
          label="Total enrolled users"
          value={metrics.totalSeats.toLocaleString("en-IN")}
          hint="Across all institutions"
          icon={Users}
        />
        <StatCard
          label="Inquiry leads"
          value={leads.length}
          hint="College demo requests"
          icon={Mail}
        />
      </div>

      {/* Tabs: Tenants and Leads */}
      <Tabs defaultValue="tenants" className="space-y-4">
        <TabsList>
          <TabsTrigger value="tenants" className="gap-2">
            <Building2 className="size-4" /> Tenants ({tenants.length})
          </TabsTrigger>
          <TabsTrigger value="leads" className="gap-2">
            <Mail className="size-4" /> Demo inquiries ({leads.length})
          </TabsTrigger>
        </TabsList>

        {/* 1. Tenants Tab */}
        <TabsContent value="tenants" className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">Registered institutions</CardTitle>
              <CardDescription>
                Live status, seat usage, monthly audio minutes, and MRR contribution for every college tenant.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Institution</TableHead>
                      <TableHead>Plan</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Seats</TableHead>
                      <TableHead>AI Minutes</TableHead>
                      <TableHead>MRR</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tenants.map((t) => {
                      const statusVariant =
                        t.status === "active"
                          ? "default"
                          : t.status === "trial"
                            ? "secondary"
                            : t.status === "suspended"
                              ? "destructive"
                              : "outline";

                      return (
                        <TableRow key={t.id}>
                          <TableCell>
                            <div className="font-medium text-sm">{t.name}</div>
                            <div className="text-xs text-muted-foreground font-mono">{t.slug}</div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="capitalize text-[11px]">
                              {t.plan}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant={statusVariant as "default" | "secondary" | "destructive" | "outline"} className="capitalize text-[11px]">
                              {t.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs">
                            <span className="font-medium">{t.seatsUsed}</span>
                            <span className="text-muted-foreground"> / {t.seatLimit}</span>
                          </TableCell>
                          <TableCell className="text-xs">
                            <span className="font-medium">{t.aiMinutesUsed}</span>
                            <span className="text-muted-foreground"> / {t.aiMinutesLimit}m</span>
                          </TableCell>
                          <TableCell className="text-xs font-medium">
                            {t.mrrInr > 0 ? `₹${t.mrrInr.toLocaleString("en-IN")}` : "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            <Link
                              href={`/platform/tenants/${t.id}`}
                              className={buttonVariants({ variant: "outline", size: "sm" })}
                            >
                              Manage
                            </Link>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. Leads Tab */}
        <TabsContent value="leads" className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">Contact & Demo inquiries</CardTitle>
              <CardDescription>
                Submissions from the landing page contact form awaiting enterprise follow-up.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {leads.length === 0 ? (
                <div className="py-12 text-center text-sm text-muted-foreground">
                  No contact inquiries recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Contact</TableHead>
                        <TableHead>College / Organization</TableHead>
                        <TableHead>Inquiry message</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {leads.map((lead) => (
                        <TableRow key={lead.id}>
                          <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                            {new Date(lead.createdAt).toLocaleDateString("en-IN", {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </TableCell>
                          <TableCell>
                            <div className="font-medium text-xs">{lead.name}</div>
                            <div className="text-xs text-muted-foreground">{lead.email}</div>
                            {lead.phone && <div className="text-[10px] text-muted-foreground">{lead.phone}</div>}
                          </TableCell>
                          <TableCell className="text-xs font-medium">
                            {lead.college || "Not specified"}
                          </TableCell>
                          <TableCell className="text-xs max-w-md">
                            <p className="line-clamp-2 text-muted-foreground">{lead.message}</p>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
