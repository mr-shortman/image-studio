import { afterEach, expect, it, vi } from "vitest";
import { r2Storage } from "../src/server/index.js";

const accountId = "0123456789abcdef0123456789abcdef";
const options = { accountId, bucket: "bilder", accessKeyId: "id", secretAccessKey: "geheim", jurisdiction: "eu" } as const;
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
  expect(request.url).toBe(`https://${accountId}.eu.r2.cloudflarestorage.com/bilder/studio/t/jobs/1`);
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

it("lehnt eine vertauschte Account-ID ab, ohne sie zu nennen", () => {
  // Ein geheimer Schlüssel hat 64 Zeichen. Als Teil der Adresse stünde er in DNS-Anfragen und Logs
  const secret = "f".repeat(64);
  const open = () => r2Storage({ ...options, accountId: secret });
  expect(open).toThrow(/accountId/);
  expect(open).not.toThrow(secret);
});

it("versucht es nach einer abgerissenen Verbindung erneut, außer beim Anlegen", async () => {
  const mock = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValue(new Response("x"));
  vi.stubGlobal("fetch", mock);
  expect((await r2Storage(options).get("t/a"))?.bytes.toString()).toBe("x");
  expect(mock).toHaveBeenCalledTimes(2);

  mock.mockReset().mockRejectedValue(new TypeError("fetch failed"));
  await expect(r2Storage(options).putIfAbsent("t/a", Buffer.from("x"), "text/plain")).rejects.toThrow("fetch failed");
  expect(mock).toHaveBeenCalledTimes(1);
});
