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
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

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

it("zeigt der Kontrolle den eigenen Hintergrund als drittes Bild", async () => {
  const mock = answer(200, { candidates: [{ content: { parts: [{ text: '{"added":[],"missing":[]}' }] } }] });
  const image = await sharp({ create: { width: 10, height: 10, channels: 3, background: "red" } }).png().toBuffer();
  const common = { photo: image, result: image, wishes: [], locale: "de" } as const;
  await gemini({ apiKey: "k" }).review!({ ...common, wishes: [], background: image });
  await gemini({ apiKey: "k" }).review!({ ...common, wishes: [] });
  const [own, usual] = mock.mock.calls.map(([, init]) => JSON.parse(String(init.body)).contents[0].parts);
  expect([own.length, usual.length]).toEqual([4, 3]);
  expect(own[3].text).toContain("Image 3 is the background");
  expect(usual[2].text).not.toContain("Image 3");
});

it("fragt beim ersten Vorschlag nach dem Rahmen um das Produkt", async () => {
  const text = '{"added":[],"missing":[],"box_2d":[0,200,950,750]}';
  const mock = answer(200, { candidates: [{ content: { parts: [{ text }] } }] });
  const image = await sharp({ create: { width: 10, height: 10, channels: 3, background: "red" } }).png().toBuffer();
  const common = { photo: image, result: image, wishes: [] as string[], locale: "de" as const };
  const located = await gemini({ apiKey: "k" }).review!({ ...common, locate: true });
  expect(located).toEqual({ added: [], missing: [], box: { top: 0, left: 0.2, bottom: 0.95, right: 0.75 } });
  const plain = await gemini({ apiKey: "k" }).review!(common);
  expect(plain.box).toBeUndefined();
  const [withBox, without] = mock.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
  expect(withBox.generationConfig.responseSchema.properties.box_2d).toBeDefined();
  expect(without.generationConfig.responseSchema.properties.box_2d).toBeUndefined();
  expect(without.contents[0].parts.at(-1).text).not.toContain("box_2d");
});

it("lässt sich Ideen von einem kleinen Modell in der Sprache des Nutzers geben", async () => {
  const mock = answer(200, { candidates: [{ content: { parts: [{ text: '["Nah an die Rosen"]' }] } }] });
  const image = await sharp({ create: { width: 10, height: 10, channels: 3, background: "red" } }).png().toBuffer();
  const ideas = await gemini({ apiKey: "k" }).ideas!({ kind: "variants", image, wishes: ["mit Kerze"], count: 6, locale: "de" });
  expect(ideas).toEqual(["Nah an die Rosen"]);
  const [url, init] = mock.mock.calls[0]!;
  expect(url).toContain("flash-lite");
  expect(String(init.body)).toContain("mit Kerze");
  expect(String(init.body)).toContain("in German");
});

it("schlägt nur Wünsche vor, die das Produkt selbst betreffen", async () => {
  const found = [
    { seen: "white ribbon, bottom right", onProduct: true, wish: "Schrift auf der Schleife gut lesbar" },
    { seen: "sign behind the wreath", onProduct: false, wish: "Schild weglassen" },
  ];
  const mock = answer(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(found) }] } }] });
  const image = await sharp({ create: { width: 10, height: 10, channels: 3, background: "red" } }).png().toBuffer();
  const wishes = await gemini({ apiKey: "k" }).ideas!({ kind: "wishes", image, wishes: [], count: 4, locale: "de" });
  expect(wishes).toEqual(["Schrift auf der Schleife gut lesbar"]);
  expect(String(mock.mock.calls[0]![1].body)).toContain("special wish");
});

it("meldet Antworten ohne Bild als abgelehnt und andere Fehler ohne Schlüssel", async () => {
  answer(200, { steps: [{ type: "model_output", content: [{ type: "text" }] }] });
  await expect(generate()).rejects.toMatchObject({ code: "content-rejected" });
  answer(400, { error: { message: "Invalid argument" } });
  const error = await generate().catch((reason: Error) => reason);
  expect(error).toMatchObject({ code: "internal", cause: { message: "Gemini 400: Invalid argument" } });
  // So antwortet die Interactions API auf einen ungültigen Schlüssel
  answer(400, [{ error: { message: "API key not valid" } }]);
  await expect(generate()).rejects.toMatchObject({ cause: { message: "Gemini 400: API key not valid" } });
});

it("versucht es bei Überlastung, Störung und abgerissener Verbindung noch zweimal", async () => {
  vi.useFakeTimers();
  const ok = () => Response.json({ steps: [{ type: "model_output", content: [{ type: "image", data: "YmlsZA==" }] }] });
  const mock = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("fetch failed"))
    .mockResolvedValueOnce(Response.json({ error: { message: "Internal" } }, { status: 500 }))
    .mockResolvedValueOnce(ok());
  vi.stubGlobal("fetch", mock);
  const image = generate();
  await vi.runAllTimersAsync();
  expect((await image).toString()).toBe("bild");
  expect(mock).toHaveBeenCalledTimes(3);

  // Danach ist Schluss, und ein Fehler in der Anfrage wird gar nicht erst wiederholt
  for (const [status, code, calls] of [[503, "busy", 3], [500, "internal", 3], [400, "internal", 1]] as const) {
    const failing = answer(status, { error: { message: "x" } });
    const failed = expect(generate()).rejects.toMatchObject({ code });
    await vi.runAllTimersAsync();
    await failed;
    expect(failing).toHaveBeenCalledTimes(calls);
  }
});
