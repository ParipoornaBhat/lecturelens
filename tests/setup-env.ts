import { config } from "dotenv";

// Force the isolated test database and storage directory.
config({ path: ".env.test", override: true, quiet: true });
(process.env as Record<string, string>).NODE_ENV = "test";
