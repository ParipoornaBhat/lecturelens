import path from "node:path";
import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

const rootDir = path.resolve(__dirname, "../..");
config({ path: path.join(rootDir, process.env.NODE_ENV === "test" ? ".env.test" : ".env"), quiet: true });

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./src/migrations",
  dbCredentials: { url: process.env.DATABASE_URL! },
  strict: true,
  verbose: true,
});
