import "server-only";
import { NextResponse, type NextRequest, connection } from "next/server";
import { z } from "zod";
import type { AuthUser } from "./auth/session";
import { env } from "./env";
import { createLogger } from "./logging";
import { assertNotImpersonating, requireApiUser } from "./authz";
import { AppError } from "./errors";

const log = createLogger("api");

export type ApiSuccess<T> = { ok: true; data: T };
export type ApiFailure = { ok: false; error: { code: string; message: string; details?: unknown } };
export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

export const ok = <T>(data: T, init?: ResponseInit) => NextResponse.json<ApiSuccess<T>>({ ok: true, data }, init);

function fail(err: AppError) {
  return NextResponse.json<ApiFailure>(
    { ok: false, error: { code: err.code, message: err.message, details: err.details } },
    { status: err.status },
  );
}

/**
 * CSRF defence for cookie-authenticated route handlers: state-changing requests must come
 * from our own origin. (Server Actions get an equivalent check from Next.js.)
 */
function assertSameOrigin(req: NextRequest) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const origin = req.headers.get("origin");
  const allowed = new Set([new URL(env().APP_URL).origin, req.nextUrl.origin]);
  if (!origin || !allowed.has(origin)) throw new AppError("FORBIDDEN", "Cross-origin request rejected");
}

type Ctx<P> = { params: Promise<P> };

/** Wrap an authenticated route handler: origin check, auth, typed errors, structured logs. */
export function apiHandler<P = Record<string, string>>(
  handler: (args: { req: NextRequest; user: AuthUser; params: P }) => Promise<Response>,
) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      await connection();
      assertSameOrigin(req);
      const user = await requireApiUser();
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) assertNotImpersonating(user);
      const params = await ctx.params;
      return await handler({ req, user, params });
    } catch (err) {
      if (err instanceof Error && err.message.includes("`connection()` rejects")) throw err;
      if (err instanceof AppError) return fail(err);
      if (err instanceof z.ZodError) {
        return fail(new AppError("VALIDATION", "Invalid request", z.flattenError(err)));
      }
      log.error("unhandled route error", { err, path: req.nextUrl.pathname, method: req.method });
      return NextResponse.json<ApiFailure>(
        { ok: false, error: { code: "INTERNAL", message: "Something went wrong. Please try again." } },
        { status: 500 },
      );
    }
  };
}

export async function parseJson<T extends z.ZodType>(req: NextRequest, schema: T): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new AppError("BAD_REQUEST", "Request body must be JSON");
  }
  return schema.parse(body);
}
