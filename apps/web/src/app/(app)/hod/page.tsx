import { redirect } from "next/navigation";
import { requirePagePermission } from "@/server/authz";

export default async function HodIndexPage() {
  await requirePagePermission("lectures.approve");
  redirect("/hod/approvals");
}
