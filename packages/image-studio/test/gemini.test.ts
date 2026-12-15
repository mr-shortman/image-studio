import sharp from "sharp";
import { afterEach, expect, it, vi } from "vitest";
import { gemini } from "../src/server/index.js";

const answer = (status: number, body: unknown) => {
  const mock = vi.fn(async (_url: string, _init: RequestInit) => Response.json(body, { status }));
  vi.stubGlobal("fetch", mock);
  return mock;
};
const input = { images: [Buffer.from("foto"), Buffer.from("kulisse")], prompt: "Kranz", aspectRatio: "4:5" } as const;
const generate = () => gemini({ apiKey: "geheim" }).generate({ ...input, images: [...input.images] });
afterEach(() => vi.unstubAllGlobals());

it("schickt die Bilder in der Reihenfolge des Prompts und untersagt das Speichern", async () => {
  const mock = answer(200, { steps: [{ type: "model_output", content: [{ type: "image", data: "YmlsZA==" }] }] });
  expect((await generate()).toString()).toBe("bild");
  const body = JSON.parse(String(mock.mock.calls[0]![1].body));
  expect(body.store).toBe(false);
  expect(body.response_format).toMatchObject({ aspect_ratio: "4:5", image_size: "1K" });
  expect(body.input.map((part: { data?: string; text?: string }) => part.text ?? atob(part.data!))).toEqual(["foto", "kulisse", "Kranz"]);
});

it("liest das Ergebnis der Kontrolle und nennt ihr die Wünsche", async () => {
  const mock = answer(200, { candidates: [{ content: { parts: [{ text: '{"added":["Ständer"],"missing":[]}' }] } }] });
  const image = await sharp({ create: { width: 10, height: 10, channels: 3, background: "red" } }).png().toBuffer();
  const review = await gemini({ apiKey: "k" }).review!({ photo: image, result: image, wishes: ["mit Kerze"], locale: "de" });
  expect(review).toEqual({ added: ["Ständer"], missing: [] });
  const body = String(mock.mock.calls[0]![1].body);
  expect(body).toContain("mit Kerze");
  expect(body).toContain("in German");
});

it("meldet Antworten ohne Bild als abgelehnt und andere Fehler ohne Schlüssel", async () => {
  answer(200, { steps: [{ type: "model_output", content: [{ type: "text" }] }] });
  await expect(generate()).rejects.toMatchObject({ code: "content-rejected" });
  answer(400, { error: { message: "Invalid argument" } });
  const error = await generate().catch((reason: Error) => reason);
  expect(error).toMatchObject({ code: "internal", cause: { message: "Gemini 400: Invalid argument" } });
});
