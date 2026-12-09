import { execSync } from "node:child_process";

/** Re-seed the demo data before every E2E run, so tests never depend on what earlier runs left behind. */
export default function globalSetup() {
  const url = process.env.DATABASE_URL ?? "";
  // The demo seed truncates every table: refuse anything that is not a *_test database.
  if (!/_test(\?|$)/.test(url)) {
    throw new Error("Refusing to seed: E2E DATABASE_URL must point at a *_test database.");
  }
  execSync("pnpm --filter @lecturelens/db exec tsx --conditions=react-server src/seed-demo.ts", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url },
  });
}
