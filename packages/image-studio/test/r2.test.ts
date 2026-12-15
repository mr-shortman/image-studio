import { afterEach, expect, it, vi } from "vitest";
import { r2Storage } from "../src/server/index.js";

const options = { accountId: "acc", bucket: "bilder", accessKeyId: "id", secretAccessKey: "geheim", jurisdiction: "eu" } as const;
const respond = (status: number, body: string | null = null) => {
  const mock = vi.fn(async (_request: Request) => new Response(body, { status }));
  vi.stubGlobal("fetch", mock);
  return mock;
};
afterEach(() => vi.unstubAllGlobals());

it("spricht die EU-Adresse an und signiert die Bedingung mit", async () => {
  const mock = respond(412);
  expect(await r2Storage({ ...options, prefix: "studio" }).putIfAbsent("t/jobs/1", Buffer.from("x"), "application/json")).toBe(false);
  const request = mock.mock.calls[0]![0];
  expect(request.url).toBe("https://acc.eu.r2.cloudflarestorage.com/bilder/studio/t/jobs/1");
  expect(request.headers.get("if-none-match")).toBe("*");
  expect(request.headers.get("authorization")).toContain("if-none-match");
});

it("unterscheidet fehlende Dateien von Fehlern und verrät keine Zugangsdaten", async () => {
  respond(404);
  expect(await r2Storage(options).get("t/a")).toBeNull();
  respond(403, "<Error><Code>AccessDenied</Code></Error>");
  await expect(r2Storage(options).get("t/a")).rejects.toThrow(/^R2 GET: 403 AccessDenied$/);
});

it("stellt direkte Uploads nur auf Wunsch bereit", async () => {
  expect(r2Storage(options).createUpload).toBeUndefined();
  const upload = await r2Storage({ ...options, directUpload: true }).createUpload!("t/a", "image/png");
  expect(upload.url).toContain("X-Amz-Expires=600");
  expect(upload.url).not.toContain("geheim");
  expect(upload.headers).toEqual({ "content-type": "image/png" });
});
