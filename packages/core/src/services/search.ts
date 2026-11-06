import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import type { AuthUser } from "../auth/session";

export type SearchHit = {
  type: "course" | "lecture" | "transcript" | "notes" | "glossary";
  id: string;
  lectureId: string | null;
  title: string;
  snippet: string;
  context: string;
  atMs: number | null;
  rank: number;
};

/**
 * Full-text search (Postgres websearch syntax: quotes, OR, -exclude). Results are always scoped:
 *  - staff: lectures they teach/assist (all lectures for course managers) in their institution;
 *  - students: published material in offerings they're actively enrolled in (no raw transcripts).
 */
export async function search(user: AuthUser, rawQuery: string, opts: { limit?: number } = {}): Promise<SearchHit[]> {
  const q = rawQuery.trim().slice(0, 200);
  if (q.length < 2) return [];
  const limit = Math.min(opts.limit ?? 40, 100);
  const isStaff = user.permissions.includes("lectures.review") || user.permissions.includes("lectures.capture") || user.permissions.includes("courses.manage");
  const isManager = user.permissions.includes("courses.manage");
  const tsq = sql`websearch_to_tsquery('simple', ${q})`;
  const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
  const hl = (col: ReturnType<typeof sql>) => sql`ts_headline('simple', ${col}, ${tsq}, 'StartSel=Â«, StopSel=Â», MaxWords=28, MinWords=12, ShortWord=2, MaxFragments=1')`;
  const match = (col: ReturnType<typeof sql>) => sql`(to_tsvector('simple', ${col}) @@ ${tsq} or ${col} ilike ${like})`;

  // Lecture ids this user may search.
  const scope = isStaff
    ? isManager
      ? sql`select l.id from lecture_sessions l join course_offerings o on o.id = l.offering_id join courses c on c.id = o.course_id where c.institution_id = ${user.institutionId} and l.deleted_at is null`
      : sql`select l.id from lecture_sessions l where l.deleted_at is null and (l.faculty_id = ${user.id} or l.offering_id in (select offering_id from course_faculty where user_id = ${user.id}))`
    : sql`select l.id from lecture_sessions l join course_enrollments e on e.offering_id = l.offering_id and e.user_id = ${user.id} and e.status = 'active' where l.status = 'published' and l.deleted_at is null`;

  const parts = [
    sql`select 'lecture' as type, l.id, l.id as lecture_id, l.title, ${hl(sql`coalesce(l.title,'') || ' ' || coalesce(l.topic,'')`)} as snippet,
          c.code || ' Â· ' || c.title as context, null::bigint as at_ms,
          ts_rank(to_tsvector('simple', coalesce(l.title,'') || ' ' || coalesce(l.topic,'')), ${tsq}) + 0.5 as rank
        from lecture_sessions l join course_offerings o on o.id = l.offering_id join courses c on c.id = o.course_id
        where l.id in (${scope}) and ${match(sql`coalesce(l.title,'') || ' ' || coalesce(l.topic,'')`)}`,
    sql`select 'notes' as type, s.id, n.session_id as lecture_id, s.heading as title, ${hl(sql`s.body_markdown`)} as snippet,
          l.title as context, null::bigint as at_ms, ts_rank(to_tsvector('simple', s.heading || ' ' || s.body_markdown), ${tsq}) as rank
        from note_sections s join lecture_notes n on n.id = s.note_id join lecture_sessions l on l.id = n.session_id
        where n.session_id in (${scope}) ${isStaff ? sql`` : sql`and n.status = 'published'`} and ${match(sql`s.heading || ' ' || s.body_markdown`)}`,
    sql`select 'glossary' as type, g.id, g.session_id as lecture_id, g.term as title, g.definition as snippet,
          l.title as context, null::bigint as at_ms, ts_rank(to_tsvector('simple', g.term || ' ' || g.definition), ${tsq}) + 0.3 as rank
        from glossary_terms g join lecture_sessions l on l.id = g.session_id
        where g.session_id in (${scope}) ${isStaff ? sql`` : sql`and g.status = 'published'`} and ${match(sql`g.term || ' ' || g.definition`)}`,
  ];
  if (isStaff) {
    parts.push(sql`select 'transcript' as type, t.id, t.session_id as lecture_id, l.title as title, ${hl(sql`coalesce(t.corrected_text, t.raw_text)`)} as snippet,
          c.code as context, t.start_ms as at_ms, ts_rank(to_tsvector('simple', coalesce(t.corrected_text, t.raw_text)), ${tsq}) as rank
        from transcript_segments t join lecture_sessions l on l.id = t.session_id join course_offerings o on o.id = l.offering_id join courses c on c.id = o.course_id
        where t.session_id in (${scope}) and coalesce(t.provider,'') <> 'mock' and ${match(sql`coalesce(t.corrected_text, t.raw_text)`)}`);
  }
  parts.push(
    isStaff
      ? sql`select 'course' as type, o.id, null::uuid as lecture_id, c.code || ' Â· ' || c.title as title, coalesce(c.description,'') as snippet,
            'Section ' || o.section as context, null::bigint as at_ms, 1.0 as rank
          from course_offerings o join courses c on c.id = o.course_id
          where c.institution_id = ${user.institutionId} ${isManager ? sql`` : sql`and o.id in (select offering_id from course_faculty where user_id = ${user.id})`}
            and ${match(sql`c.code || ' ' || c.title || ' ' || coalesce(c.description,'')`)}`
      : sql`select 'course' as type, o.id, null::uuid as lecture_id, c.code || ' Â· ' || c.title as title, coalesce(c.description,'') as snippet,
            'Section ' || o.section as context, null::bigint as at_ms, 1.0 as rank
          from course_offerings o join courses c on c.id = o.course_id join course_enrollments e on e.offering_id = o.id and e.user_id = ${user.id} and e.status = 'active'
          where ${match(sql`c.code || ' ' || c.title || ' ' || coalesce(c.description,'')`)}`,
  );

  const rows = await db.execute<{ type: SearchHit["type"]; id: string; lecture_id: string | null; title: string; snippet: string; context: string; at_ms: string | null; rank: number }>(
    sql`select * from (${sql.join(parts, sql` union all `)}) r order by rank desc, title limit ${limit}`,
  );
  return rows.map((r) => ({ type: r.type, id: r.id, lectureId: r.lecture_id, title: r.title, snippet: r.snippet, context: r.context, atMs: r.at_ms != null ? Number(r.at_ms) : null, rank: Number(r.rank) }));
}
