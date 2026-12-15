import "dotenv/config";

import { defineConfig, env } from "prisma/config";

const databaseUrl = env("DATABASE_URL").replace(
  "${POSTGRES_PASSWORD}",
  encodeURIComponent(env("POSTGRES_PASSWORD")),
);

export default defineConfig({
  schema: "apps/api/prisma/schema.prisma",
  migrations: {
    path: "apps/api/prisma/migrations",
  },
  datasource: {
    url: databaseUrl,
  },
});