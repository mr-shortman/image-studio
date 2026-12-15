// Eine reine Vite-App braucht für das Studio ein kleines Backend. Hier laufen beide im selben Prozess.
import { createServer } from "node:http";
import { getRequestListener } from "@hono/node-server";
import { Hono } from "hono";
import { createImageStudio, defaultLooks, demoModel, fileStorage, gemini, postgresDatabase, r2Storage } from "@kalendium/image-studio/server";
import { Pool } from "pg";
import { createServer as createVite } from "vite";

const port = Number(process.env.PORT ?? 5180);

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
});

const app = new Hono();
app.all("/api/image-studio/*", (context) => studio.fetch(context.req.raw));
const api = getRequestListener(app.fetch);

const server = createServer();
const vite = await createVite({ server: { middlewareMode: true, hmr: { server } } });
server.on("request", (request, response) => {
  if (request.url?.startsWith("/api/")) void api(request, response);
  else vite.middlewares(request, response);
});
server.listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
