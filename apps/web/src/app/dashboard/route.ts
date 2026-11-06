import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { homeFor } from "@/lib/permissions";

/** Role-aware landing redirect. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  return NextResponse.redirect(new URL(user ? homeFor(user.roles) : "/login", req.url));
}
