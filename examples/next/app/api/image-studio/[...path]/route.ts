import { after } from "next/server";
import { createImageStudio, defaultLooks, demoModel, fileStorage, gemini, postgresDatabase, r2Storage } from "@kalendium/image-studio/server";
import { Pool } from "pg";

const {
  GEMINI_API_KEY,
  DATABASE_URL,
  R2_ACCOUNT_ID,
  R2_BUCKET,
  R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY,
  R2_JURISDICTION,
  R2_PREFIX,
} = process.env;

// R2, sobald Zugangsdaten in der Umgebung stehen, sonst die lokale Platte
const storage = R2_BUCKET
  ? r2Storage({
      accountId: R2_ACCOUNT_ID ?? "",
      bucket: R2_BUCKET,
      accessKeyId: R2_ACCESS_KEY_ID ?? "",
      secretAccessKey: R2_SECRET_ACCESS_KEY ?? "",
      ...(R2_PREFIX ? { prefix: R2_PREFIX } : {}),
      ...(R2_JURISDICTION === "eu" ? { jurisdiction: "eu" as const } : {}),
    })
  : fileStorage({ directory: process.env.STUDIO_DATA ?? ".studio-data" });

const studio = createImageStudio({
  basePath: "/api/image-studio",
  looks: defaultLooks,
  storage,
  // Ohne Datenbank bleiben die Durchläufe im Browser des Nutzers
  ...(DATABASE_URL ? { database: postgresDatabase({ client: new Pool({ connectionString: DATABASE_URL }) }) } : {}),
  authorize: () => ({ tenantId: "demo" }), // Nur für die lokale Demo: hier gehört deine Anmeldung hin
  model: GEMINI_API_KEY ? gemini({ apiKey: GEMINI_API_KEY }) : demoModel(),
  showCosts: true,
  waitUntil: after,
});

export const GET = studio.fetch;
export const POST = studio.fetch;
export const PUT = studio.fetch;
