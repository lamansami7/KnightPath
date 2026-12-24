import { defineConfig } from "drizzle-kit";
import { config } from "dotenv";

// Schema operations use DIRECT_URL (Neon direct connection) when set,
// falling back to the app's pooled DATABASE_URL.
config();

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DIRECT_URL || process.env.DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5432/app_db",
  },
});
