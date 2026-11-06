import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

function readEnv() {
  const envPath = path.join(rootDir, ".env");
  if (!fs.existsSync(envPath)) return {};
  const result = {};
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function canConnect(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (ok) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(2000);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

async function waitForPostgres(host, port) {
  for (let i = 0; i < 30; i++) {
    if (await canConnect(host, port)) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Postgres did not accept connections on ${host}:${port}`);
}

async function ensureDatabase(databaseUrl) {
  const parsed = new URL(databaseUrl);
  const dbName = parsed.pathname.slice(1);
  const host = parsed.hostname || "localhost";
  const port = Number(parsed.port || 5432);

  console.log(`Checking Postgres on ${host}:${port}...`);
  await waitForPostgres(host, port);

  // Connect to default 'postgres' database to check if target exists
  const adminUrl = new URL(databaseUrl);
  adminUrl.pathname = "/postgres";
  const adminSql = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });
  try {
    const [row] = await adminSql`SELECT 1 FROM pg_database WHERE datname = ${dbName}`;
    if (!row) {
      console.log(`Creating database ${dbName}...`);
      await adminSql.unsafe(`CREATE DATABASE "${dbName}"`);
    }
  } finally {
    await adminSql.end();
  }

  // Run migrations
  console.log("Applying migrations...");
  execSync("pnpm db:migrate", { cwd: rootDir, stdio: "inherit" });

  // Check if empty, then seed
  const appSql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  let empty = false;
  try {
    const [userRow] = await appSql`SELECT COUNT(*)::int as count FROM users`;
    if (!userRow || userRow.count === 0) {
      empty = true;
    }
  } catch {
    empty = true;
  } finally {
    await appSql.end();
  }

  if (empty) {
    console.log("Database is empty. Seeding...");
    execSync("pnpm db:seed", { cwd: rootDir, stdio: "inherit" });
  }
}

async function main() {
  const env = readEnv();
  const dbUrl = env.DATABASE_URL || "postgres://postgres:postgres@localhost:5432/lecturelens";
  await ensureDatabase(dbUrl);

  console.log("Starting LectureLens dev (web + worker)...");
  const child = spawn("pnpm", ["dev"], { cwd: rootDir, stdio: "inherit", shell: true });
  process.on("SIGINT", () => child.kill("SIGINT"));
  process.on("SIGTERM", () => child.kill("SIGTERM"));
  child.on("exit", (code) => process.exit(code ?? 0));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
