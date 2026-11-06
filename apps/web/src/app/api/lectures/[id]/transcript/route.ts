import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { getTranscript } from "@/server/services/transcript";

/** Transcript segments + chunk statuses. `?since=<cursor>` returns only changes (for polling). */
export const GET = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "review");
  const since = req.nextUrl.searchParams.get("since");
  const sinceDate = since ? new Date(since) : undefined;
  return ok(await getTranscript(params.id, { since: sinceDate && !isNaN(sinceDate.getTime()) ? sinceDate : undefined }));
});
