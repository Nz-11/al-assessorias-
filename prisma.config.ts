import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Next.js usa .env.local; a CLI do Prisma precisa carregá-lo explicitamente.
config({ path: ".env.local", quiet: true });
config({ quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  // Migrations usam a conexão direta (porta 5432), não o pooler.
  datasource: {
    url: process.env.DIRECT_URL ?? "",
  },
});
