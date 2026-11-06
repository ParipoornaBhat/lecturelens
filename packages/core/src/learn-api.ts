import "server-only";
import { NextResponse, type NextRequest, connection } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "./auth/session";
import { env } from "./env";
import { createLogger } from "./logging";
import { AppError } from "./errors";
import { resolveLinkToken, type StudentAccess } from "./services/delivery";

const log = createLogger("learn-api");

/**
 * Student-facing API. Access is either:
 *  - a personal lecture link (X-Lecture-Token header â€“ not a cookie, so no CSRF exposure), or
 *  - a signed-in student session (same-origin enforced for writes).
 * Both resolve to { lectureId, studentId }; enrollment + publication are checked in the services.
 */
export function learnHandler<P extends { lectureId: string }>(handler: (args: { req: NextRequest; access: StudentAccess; params: P }) => Promise<Response>) {
  return async (req: NextRequest, ctx: { params: Promise<P> }) => {
    try {
      await connection();
      const params = await ctx.params;
      if (!/^[0-9a-f-]{36}$/i.test(params.lectureId)) throw new AppError("NOT_FOUND", "Not found");
      const token = req.headers.get("x-lecture-token") ?? req.nextUrl.searchParams.get("t");
      let access: StudentAccess | null = null;
      if (token) {
        access = await resolveLinkToken(token);
      } else {
        const user = await getCurrentUser();
        if (user && !["GET", "HEAD"].includes(req.method)) {
          const origin = req.headers.get("origin");
          if (!origin || ![new URL(env().APP_URL).origin, req.nextUrl.origin].includes(origin)) throw new AppError("FORBIDDEN", "Cross-origin request rejected");
          if (user.impersonator) throw new AppError("FORBIDDEN", "Changes are disabled while viewing as another user.");
        }
        if (user?.permissions.includes("learning.access")) access = { lectureId: params.lectureId, studentId: user.id, via: "portal" };
      }
      if (!access || access.lectureId !== params.lectureId) throw new AppError("NOT_FOUND", "This lecture link is invalid or has expired.");
      return await handler({ req, access, params });
    } catch (err) {
      if (err instanceof Error && err.message.includes("`connection()` rejects")) throw err;
      if (err instanceof AppError) return NextResponse.json({ ok: false, error: { code: err.code, message: err.message } }, { status: err.status });
      if (err instanceof z.ZodError) return NextResponse.json({ ok: false, error: { code: "VALIDATION", message: "Invalid request" } }, { status: 422 });
      log.error("learn api error", { err, path: req.nextUrl.pathname });
      return NextResponse.json({ ok: false, error: { code: "INTERNAL", message: "Something went wrong. Please try again." } }, { status: 500 });
    }
  };
}
