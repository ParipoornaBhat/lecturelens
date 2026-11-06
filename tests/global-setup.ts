import { execSync } from "node:child_process";
import { config } from "dotenv";

/** Migrate the test database once before the suite. Each test file re-seeds as needed. */
export default function setup() {
  config({ path: ".env.test", override: true, quiet: true });
  if (!process.env.DATABASE_URL?.includes("_test")) {
    throw new Error("Refusing to run tests: DATABASE_URL in .env.test must point at a *_test database.");
  }
  execSync("npx tsx packages/db/src/migrate.ts", { stdio: "inherit", env: { ...process.env, NODE_ENV: "test" } });
}
