/**
 * Minimal structured logger (JSON lines in production, readable in development).
 * Replace `emit` with a transport (pino, OpenTelemetry, Sentry â€¦) without touching call sites.
 */
type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

const isProd = process.env.NODE_ENV === "production";

function serializeError(err: unknown) {
  if (err instanceof Error) return { name: err.name, message: err.message, stack: isProd ? undefined : err.stack };
  return err;
}

function emit(level: Level, msg: string, fields?: Fields) {
  const record = {
    t: new Date().toISOString(),
    level,
    msg,
    ...Object.fromEntries(Object.entries(fields ?? {}).map(([k, v]) => [k, k === "err" ? serializeError(v) : v])),
  };
  const line = isProd ? JSON.stringify(record) : `[${level}] ${msg}${fields ? " " + JSON.stringify(record) : ""}`;
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else if (level !== "debug" || !isProd) console.log(line);
}

export function createLogger(scope: string, base: Fields = {}) {
  const log = (level: Level) => (msg: string, fields?: Fields) => emit(level, msg, { scope, ...base, ...fields });
  return {
    debug: log("debug"),
    info: log("info"),
    warn: log("warn"),
    error: log("error"),
    child: (more: Fields) => createLogger(scope, { ...base, ...more }),
  };
}

export const logger = createLogger("app");
