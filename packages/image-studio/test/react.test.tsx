// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EMPTY_STATE, type Session, type SessionState, type StudioConfig, type StudioResult } from "../src/contract/index.js";
import {
  ImageStudio,
  StudioClientError,
  defaultComponents,
  germanFormal,
  useImageStudio,
  useStudio,
  type ImageStudioProps,
  type Studio,
  type StudioClient,
} from "../src/react/index.js";
import { createApi } from "../src/react/api.js";
import { preparePhoto } from "../src/react/photo.js";
import { mergeText, strings } from "../src/react/strings.js";
import { themeVariables } from "../src/react/theme.js";

const config: StudioConfig = {
  contractVersion: 6,
  looks: [
    { id: "warm", version: 1, label: { de: "Warm", en: "Warm" } },
    { id: "hell", version: 1, label: { de: "Hell", en: "Bright" } },
  ],
  limits: { maxVariants: 8, maxUploadBytes: 1, maxTextLength: 500 },
  demo: false,
  sessions: { storage: "browser", scope: "s" },
};
const result: StudioResult = {
  assetId: "bild",
  url: "/api/assets/bild",
  width: 10,
  height: 10,
  mimeType: "image/png",
  origin: "ai-product",
  recipe: { task: "proposal", look: { id: "warm", version: 1 }, aspectRatio: "1:1", model: "m", texts: [] },
};
const props: ImageStudioProps = { endpoint: "/api", onSelect: () => {} };

const ID = "11111111-1111-4111-8111-111111111111";

/** Ein Durchlauf mit einem fertigen Vorschlag, in diesem Tab zuletzt geöffnet. */
const saveSession = (change: Partial<SessionState>, id = ID) => {
  const version = { id: "v1", text: "", jobId: "j", index: 0, variant: { status: "done", result } } as const;
  const state: SessionState = { ...EMPTY_STATE, step: 2, photoAssetId: "foto", versions: [version], ...change };
  const session: Session = { id, productId: null, createdAt: 1, updatedAt: 1, archivedAt: null, state };
  localStorage.setItem(`image-studio:3:${JSON.stringify(["/api", "s", null])}:${id}`, JSON.stringify(session));
  sessionStorage.setItem(`image-studio:open:${JSON.stringify(["/api", null])}`, id);
};

let root: Root;
let container: HTMLElement;
const render = async (node: ReactNode) => {
  await act(async () => root.render(node));
  const host = container.firstElementChild!;
  return { host, studio: (host.shadowRoot ?? host) as ShadowRoot | Element };
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(config)));
  sessionStorage.clear();
  localStorage.clear();
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

test("Theme wird zu CSS-Variablen", () => {
  expect(themeVariables({ onAccent: "var(--x)", headingWeight: 400, radius: undefined })).toEqual({
    "--is-on-accent": "var(--x)",
    "--is-heading-weight": "400",
  });
});

test("Eigene Texte ersetzen nur, was angegeben ist", () => {
  const text = mergeText(strings.de, { back: "Retour", close: undefined, errors: { busy: "Besetzt" } });
  expect(text.back).toBe("Retour");
  expect(text.close).toBe("Schließen");
  expect(text.errors.busy).toBe("Besetzt");
  expect(text.errors.offline).toBe(strings.de.errors.offline);
});

test("Die Sie-Form ersetzt jeden Text, der sonst duzt", () => {
  const informal = /\b(du|dich|dir|dein\w*)\b|\b(Wähle|Tippe|Passe|Beschreibe|Lade|Ändere|Versuche|Speichere|Nimm|Sag|geh|Überrasch)\b/i;
  const all = (value: unknown): string[] => {
    if (typeof value === "string") return [value];
    // Texte mit einer Zahl darin: Einzahl und Mehrzahl
    if (typeof value === "function") return [value(1), value(2)] as string[];
    return Object.values(value as object).flatMap(all);
  };
  expect(all(strings.de).filter((text) => informal.test(text)).length).toBeGreaterThan(30);
  expect(all(mergeText(strings.de, germanFormal)).filter((text) => informal.test(text))).toEqual([]);
});

test("Eigene Komponenten ersetzen die mitgelieferten und lesen den Zustand", async () => {
  const { host, studio } = await render(
    <ImageStudio
      {...props}
      theme={{ accent: "red" }}
      components={{
        Heading: ({ title }) => <h1>{title}</h1>,
        Stepper: () => <output>{useStudio().steps.length}</output>,
        PhotoStep: () => (
          <section>
            <defaultComponents.PhotoStep />
          </section>
        ),
        Button: undefined,
      }}
      text={{ photoTitle: "Was zeigen Sie?" }}
    />,
  );
  expect(host.shadowRoot).not.toBeNull();
  expect((host as HTMLElement).style.getPropertyValue("--is-accent")).toBe("red");
  expect(studio.querySelector("section h1")?.textContent).toBe("Was zeigen Sie?");
  expect(studio.querySelector("output")?.textContent).toBe("3");
  expect(studio.querySelector("[part~=button-primary]")?.textContent).toBe("Foto auswählen");
});

test("Ohne Abschottung liegt das Studio im Dokument und räumt sein CSS wieder auf", async () => {
  const before = document.adoptedStyleSheets.length;
  const { host } = await render(
    <ImageStudio {...props} isolated={false} css=".x {}" classNames={{ "button-primary": "app-button" }} />,
  );
  expect(host.shadowRoot).toBeNull();
  expect(host.querySelector(".is-button-primary")?.classList).toContain("app-button");
  expect(document.adoptedStyleSheets).toHaveLength(before + 2);

  await render(<ImageStudio {...props} isolated={false} unstyled />);
  expect(document.adoptedStyleSheets).toHaveLength(before);
});

test("Abgeschaltete Teile fehlen, auch in einer alten Sitzung", async () => {
  saveSession({ step: 3, approvedId: "v1" });
  const onSelect = vi.fn();
  const { studio } = await render(<ImageStudio {...props} onSelect={onSelect} features={{ variants: false }} />);
  expect(studio.querySelectorAll("[part~=step]")).toHaveLength(2);
  expect(studio.querySelector("[part~=use-only]")).toBeNull();

  const button = studio.querySelector<HTMLButtonElement>("[part~=actions] [part~=button-primary]")!;
  expect(button.textContent).toBe("1 Bild übernehmen");
  await act(async () => button.click());
  expect(onSelect).toHaveBeenCalledOnce();
  expect(onSelect.mock.calls[0]![0]).toMatchObject([{ assetId: "bild" }]);
});

test("Das erste Format ist vorausgewählt, ein einzelnes braucht keine Auswahl", async () => {
  let studio!: Studio;
  const Probe = ({ ratios }: { ratios: Studio["aspectRatios"] }) => {
    studio = useImageStudio({ ...props, aspectRatios: ratios });
    return null;
  };
  await act(async () => root.render(<Probe ratios={["16:9", "1:1"]} />));
  expect(studio.state.aspectRatio).toBe("16:9");

  saveSession({ step: 1 });
  await act(async () => root.render(null));
  const view = await render(<ImageStudio {...props} aspectRatios={["1:1"]} />);
  expect(view.studio.querySelector("[part~=looks]")).not.toBeNull();
  expect(view.studio.querySelector("[part~=formats]")).toBeNull();
});

test("Der eigene Hook wechselt nur in erreichbare Schritte", async () => {
  saveSession({});
  let studio!: Studio;
  const Probe = () => {
    studio = useImageStudio(props);
    return null;
  };
  await act(async () => root.render(<Probe />));
  await act(async () => studio.goTo(3));
  expect(studio.state.step).toBe(2);
  await act(async () => studio.approve());
  expect(studio.state.step).toBe(3);
  expect(studio.chosen).toMatchObject([{ assetId: "bild" }]);
});

test("Seitenleiste wechselt den Durchlauf, Bestätigung und Fehler bleiben beim alten", async () => {
  saveSession({ text: "Rosen", photoAssetId: undefined }, "22222222-2222-4222-8222-222222222222");
  saveSession({});
  let studio!: Studio;
  const Probe = () => {
    studio = useStudio();
    return <ul>{studio.sessions?.sessions.map(({ id }) => <li key={id}>{id}</li>)}</ul>;
  };
  const view = await render(<ImageStudio {...props} components={{ Sidebar: Probe }} />);
  expect(view.studio.querySelectorAll("[part~=sidebar] li")).toHaveLength(2);
  await act(async () => studio.finish([result]));
  expect(view.studio.querySelector("[part~=message-badge]")).not.toBeNull();

  await act(async () => studio.openSession("22222222-2222-4222-8222-222222222222"));
  expect([studio.state.text, studio.finished]).toEqual(["Rosen", 0]);
  await act(async () => studio.openSession(ID));
  expect([studio.state.takenOver, studio.finished]).toEqual([true, 0]);
});

test("Die mitgelieferte Seitenleiste lässt sich gestalten und abschalten", async () => {
  saveSession({});
  const { studio } = await render(<ImageStudio {...props} classNames={{ "run-current": "mine" }} />);
  expect(studio.querySelectorAll("[part~=run].mine")).toHaveLength(1);
  expect(studio.querySelector("[part~=run-status]")?.textContent).toBe("Vorschlag ansehen");
  const view = await render(<ImageStudio {...props} sidebar={false} />);
  expect(view.studio.querySelector("[part~=runs]")).toBeNull();
  expect(view.studio.querySelector("[part~=stage]")).not.toBeNull();
});

test("In Arbeit zeigt eingeklappt bis zu zwei Durchläufe, ausgeklappt alle", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => (String(url).includes("/jobs") ? new Promise<Response>(() => {}) : Promise.resolve(Response.json(config)))),
  );
  const start = (count: number) => {
    for (let n = 1; n <= count; n++) {
      const version = { id: "v1", text: "", jobId: `j${n}`, index: 0, variant: { status: "running" } } as const;
      saveSession({ versions: [version] }, `${n}${ID.slice(1)}`);
    }
  };
  const find = (studio: ShadowRoot | Element) => ({
    cards: () => studio.querySelectorAll("[part~=run-footer] [part~=run]").length,
    toggle: (label: string) =>
      [...studio.querySelectorAll<HTMLButtonElement>("button[part~=run-section-title]")].find((b) => b.textContent!.startsWith(label)),
  });
  start(3);
  const { cards, toggle } = find((await render(<ImageStudio {...props} />)).studio);
  expect(cards()).toBe(2);
  await act(async () => toggle("In Arbeit")!.click());
  expect([cards(), toggle("In Arbeit")!.getAttribute("aria-expanded")]).toEqual([3, "true"]);
  // Das Archiv klappt In Arbeit wieder ein, die beiden Karten bleiben
  await act(async () => toggle("Archiv")!.click());
  expect(cards()).toBe(2);

  // Ist schon alles zu sehen, gibt es nichts auszuklappen
  await act(async () => root.render(null));
  localStorage.clear();
  start(2);
  const few = find((await render(<ImageStudio {...props} />)).studio);
  expect(few.cards()).toBe(2);
  expect(few.toggle("In Arbeit")).toBeUndefined();
});

test("Zuschneiden startet einen Auftrag im offenen Durchlauf und zeigt ihn als eigene Kachel", async () => {
  const large = { ...result, width: 1024, height: 1024 };
  const version = { id: "v1", text: "", jobId: "j", index: 0, variant: { status: "done", result: large } } as const;
  saveSession({ step: 3, approvedId: "v1", versions: [version], selected: ["bild"] });
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (!String(url).includes("/jobs")) return Response.json(config);
      if (init?.method !== "POST") return new Promise<Response>(() => {});
      bodies.push(JSON.parse(String(init.body)));
      return Response.json({ id: "crop-job", status: "running", variants: [{ index: 0, text: "", status: "running" }] });
    }),
  );
  const { studio } = await render(<ImageStudio {...props} />);
  const click = (selector: string, label: string) => {
    const button = [...studio.querySelectorAll<HTMLButtonElement>(selector)].find((b) => b.textContent === label || b.title === label);
    return act(async () => button!.click());
  };
  await click("[part~=tile-corner]", "Zuschneiden");
  expect(studio.querySelector("[part~=crop-stage]")).not.toBeNull();
  // Liegt das Studio selbst in einem Dialog, darf Escape nicht beide schließen
  const host = vi.fn();
  document.addEventListener("keydown", host);
  const escape = () => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  escape();
  expect(host).not.toHaveBeenCalled();
  await click("[part~=format]", "16:9");
  await click("[part~=dialog] [part~=button-primary]", "Zuschneiden");

  expect(bodies).toMatchObject([{ task: "crop", baseAssetId: "bild", aspectRatio: "16:9", sessionId: ID, texts: [""] }]);
  // Der Dialog ist zu, sein Inhalt blendet noch aus
  expect(studio.querySelector("dialog[open]")).toBeNull();
  escape();
  expect(host).toHaveBeenCalledOnce();
  document.removeEventListener("keydown", host);
  expect(studio.querySelector("[part~=tile-pending] [part~=tile-label]")?.textContent).toBe("16:9");
});

/** Beantwortet POST /jobs erst auf Zuruf, damit der Moment davor sichtbar wird. */
const holdJobs = () => {
  const bodies: Record<string, unknown>[] = [];
  let answer!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/uploads")) {
        return Response.json({ assetId: "neu", upload: { url: "/api/uploads/neu", method: "PUT", headers: {} } });
      }
      if (!String(url).includes("/jobs")) return Response.json(config);
      if (init?.method !== "POST") return new Promise<Response>(() => {});
      bodies.push(JSON.parse(String(init.body)));
      return new Promise<Response>((resolve) => (answer = resolve));
    }),
  );
  const job = { id: "job", status: "running", variants: [{ index: 0, text: "", status: "running" }] };
  return {
    bodies,
    accept: () => act(async () => answer(Response.json(job))),
    reject: () => act(async () => answer(Response.json({ error: "busy" }, { status: 503 }))),
  };
};
const holdUploads = () => {
  const requests: { upload: { onprogress?: (event: unknown) => void }; status: number; onload?: () => void }[] = [];
  vi.stubGlobal(
    "XMLHttpRequest",
    class {
      upload = {};
      status = 0;
      responseText = "";
      open() {}
      setRequestHeader() {}
      send() {
        requests.push(this);
      }
    },
  );
  return requests;
};
const renderHook = async () => {
  const seen = {} as { studio: Studio };
  const Probe = () => {
    seen.studio = useImageStudio(props);
    return null;
  };
  await act(async () => root.render(<Probe />));
  return seen;
};

test("Eine Änderung ist sofort zu sehen und wird bei Ablehnung zurückgenommen", async () => {
  saveSession({});
  const jobs = holdJobs();
  const seen = await renderHook();
  await act(async () => void seen.studio.refine("heller"));
  expect(seen.studio.current).toMatchObject({ text: "heller", variant: { status: "running" } });
  // Bis der Server zugesagt hat, gibt es keinen anderen Schritt und keinen zweiten Auftrag
  expect(seen.studio.steps.map(({ reachable }) => reachable)).toEqual([false, true, false]);
  await act(async () => void seen.studio.propose());
  expect(jobs.bodies).toHaveLength(1);

  await jobs.reject();
  expect(seen.studio.current?.id).toBe("v1");
  expect([seen.studio.error, seen.studio.submitting, seen.studio.state.versions.length]).toEqual(["busy", false, 1]);

  await act(async () => void seen.studio.refine("heller"));
  const shown = seen.studio.current!.id;
  await jobs.accept();
  expect(seen.studio.current).toMatchObject({ id: shown, jobId: "job", text: "heller" });
  expect(seen.studio.state.versions).toHaveLength(2);
});

test("Geplante Varianten gelten nach einer Ablehnung wieder als geplant", async () => {
  const shots = [{ id: "s1", text: "Nah" }, { id: "s2", text: "Dunkel" }];
  saveSession({ step: 3, approvedId: "v1", shots });
  const jobs = holdJobs();
  const seen = await renderHook();
  await act(async () => void seen.studio.createShots(shots));
  expect(seen.studio.state.shots.map(({ variant }) => variant?.status)).toEqual(["running", "running"]);
  await jobs.reject();
  expect(seen.studio.state.shots).toEqual(shots);
});

const image = (assetId: string, change: Partial<StudioResult["recipe"]> = {}): StudioResult => ({
  ...result,
  assetId,
  recipe: { ...result.recipe, ...change },
});
const done = (id: string, value: StudioResult, text = "") =>
  ({ id, text, jobId: `job-${id}`, index: 0, variant: { status: "done", result: value } }) as const;
const failed = { status: "failed", error: "busy" } as const;

test("Ein gescheiterter zweiter Vorschlag wird als Vorschlag wiederholt, nicht als Änderung des ersten", async () => {
  const second = { id: "v2", text: "", jobId: "j2", index: 0, variant: failed };
  saveSession({ versions: [done("v1", image("a")), second], currentId: "v2", lookId: "hell" });
  const jobs = holdJobs();
  const { studio } = await render(<ImageStudio {...props} />);
  await act(async () => studio.querySelector<HTMLButtonElement>("[part~=actions] [part~=button-primary]")!.click());
  expect(jobs.bodies).toMatchObject([{ task: "proposal", lookId: "hell", texts: [""] }]);
  // Darunter liegt die neue Kulisse, nicht das Bild des ersten Vorschlags
  expect(studio.querySelector("[part~=heading-title]")?.textContent).toBe(strings.de.creatingTitle);
  expect(studio.querySelector("[part~=stage-image]")?.getAttribute("src")).toBe("/api/looks/hell");
});

test("Eine Änderung an einer älteren Version bleibt auch beim Wiederholen bei dieser", async () => {
  const versions = [done("v1", image("a", { aspectRatio: "4:5" })), done("v2", image("b"))];
  saveSession({ versions, currentId: "v1" });
  const jobs = holdJobs();
  const seen = await renderHook();
  await act(async () => void seen.studio.refine("heller"));
  expect(jobs.bodies[0]).toMatchObject({ task: "refine", baseAssetId: "a", aspectRatio: "4:5" });
  await jobs.accept();

  const { versions: started } = seen.studio.state;
  await act(async () => root.render(null));
  saveSession({ versions: started.map((shot) => (shot.baseAssetId ? { ...shot, variant: failed } : shot)), currentId: started[2]!.id });
  const again = await renderHook();
  await act(async () => void again.studio.retryVersion());
  expect(jobs.bodies[1]).toMatchObject({ task: "refine", baseAssetId: "a", aspectRatio: "4:5", texts: ["heller"] });
});

test("Bilder behalten ihr Format, auch wenn in Schritt 1 inzwischen ein anderes gewählt ist", async () => {
  const shots = [{ id: "s1", text: "Nah" }];
  saveSession({ step: 3, versions: [done("v1", image("a", { aspectRatio: "4:5" }))], approvedId: "v1", aspectRatio: "16:9", shots });
  const jobs = holdJobs();
  let seen!: Studio;
  const Probe = () => {
    seen = useStudio();
    return null;
  };
  const { studio } = await render(<ImageStudio {...props} components={{ Stepper: Probe }} />);
  const ratio = (part: string) => studio.querySelector<HTMLElement>(`[part~=${part}]`)!.style.getPropertyValue("--_ratio");
  expect(ratio("grid")).toBe("0.8");
  await act(async () => void seen.createShots(shots));
  expect(jobs.bodies).toMatchObject([{ task: "variants", aspectRatio: "4:5" }]);
  await jobs.accept();
  await act(async () => seen.goTo(2));
  expect(ratio("stage")).toBe("0.8");
});

test("Das Bild ist schon zu sehen, während es noch geprüft wird", async () => {
  vi.stubGlobal("Image", class { onload?: () => void; set src(_: string) { queueMicrotask(() => this.onload?.()); } });
  const version = { id: "v1", text: "", jobId: "j", index: 0, variant: { status: "running", step: "generating" } } as const;
  saveSession({ versions: [version], lookId: "warm" });
  let answer!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      String(url).includes("/jobs") ? new Promise<Response>((resolve) => (answer = resolve)) : Promise.resolve(Response.json(config)),
    ),
  );
  const { studio } = await render(<ImageStudio {...props} />);
  const shown = () => [...studio.querySelectorAll("[part~=stage-image]")].at(-1)!;
  expect(shown().getAttribute("src")).toBe("/api/looks/warm");

  const variant = { index: 0, text: "", status: "running", step: "checking", previewAssetId: "frueh" };
  await act(async () => answer(Response.json({ id: "j", status: "running", variants: [variant] })));
  expect(shown().getAttribute("src")).toBe("/api/assets/frueh?w=1200");
  expect(shown().getAttribute("part")).not.toContain("waiting");
  expect(studio.querySelector("[part~=status]")?.textContent).toBe(strings.de.working.checking);
  expect(studio.querySelector("[part~=heading-lead]")?.textContent).toBe(strings.de.checkingLead);
  // Weiter geht es erst mit dem fertigen Bild
  expect(studio.querySelector("[part~=actions] [part~=button-primary]")).toBeNull();
});

test("Ein bemängeltes Bild lässt sich auch in Schritt 3 korrigieren und ersetzt das alte in der Auswahl", async () => {
  const flagged = { ...image("b"), review: { added: ["Draht"], missing: [] } };
  const crop = { ...image("c", { task: "crop" }), review: flagged.review };
  const shots = [done("s1", flagged, "Nah"), done("s2", crop)];
  saveSession({ step: 3, versions: [done("v1", image("a"))], approvedId: "v1", shots, selected: ["a", "b"] });
  const bodies: Record<string, unknown>[] = [];
  let answer!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (!String(url).includes("/jobs")) return Response.json(config);
      if (init?.method !== "POST") return new Promise<Response>((resolve) => (answer = resolve));
      bodies.push(JSON.parse(String(init.body)));
      return Response.json({ id: "fix", status: "running", variants: [{ index: 0, text: "", status: "running" }] });
    }),
  );
  let seen!: Studio;
  const Probe = () => {
    seen = useStudio();
    return null;
  };
  const { studio } = await render(<ImageStudio {...props} components={{ Stepper: Probe }} />);
  const fixes = () => studio.querySelectorAll<HTMLButtonElement>("[part~=tile-fix]");
  // Am Zuschnitt fehlt der Button, korrigiert wird sein Ausgangsbild
  expect(fixes()).toHaveLength(1);
  await act(async () => fixes()[0]!.click());
  expect(bodies).toMatchObject([{ task: "refine", baseAssetId: "b", texts: [strings.de.fixAdded("Draht")] }]);
  expect(seen.state.shots.at(-1)).toMatchObject({ baseAssetId: "b", variant: { status: "running" } });
  expect(fixes()).toHaveLength(0);

  const variant = { index: 0, text: "", status: "done", result: image("neu") };
  await act(async () => answer(Response.json({ id: "fix", status: "done", variants: [variant] })));
  expect(seen.state.selected).toEqual(["a", "neu"]);
  expect(seen.state.shots).toHaveLength(3);
});

test("Mehr Bilder, als der Host aufnehmen kann, lassen sich nicht übernehmen", async () => {
  const shots = [done("s1", image("b")), done("s2", image("c"))];
  saveSession({ step: 3, versions: [done("v1", image("a"))], approvedId: "v1", shots, selected: ["a", "b", "c"] });
  const { studio } = await render(<ImageStudio {...props} maxImages={2} />);
  const button = () => studio.querySelector<HTMLButtonElement>("[part~=actions] [part~=button-primary]")!;
  const hint = () => studio.querySelector("[part~=actions-hint]")!.textContent;
  expect([hint(), button().textContent, button().disabled]).toEqual(["Wähle höchstens 2 Bilder", "3 Bilder übernehmen", true]);
  await act(async () => studio.querySelector<HTMLButtonElement>("button[part~=tile-frame]")!.click());
  expect([hint(), button().textContent, button().disabled]).toEqual(["", "2 Bilder übernehmen", false]);
});

test("Fotos werden vor dem Hochladen verkleinert, nur unlesbare bleiben unverändert", async () => {
  const close = vi.fn();
  const size = { width: 4000, height: 3000, close };
  vi.stubGlobal("createImageBitmap", vi.fn(async () => size));
  const drawn: number[][] = [];
  let pixel = [20, 120, 220, 255];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () =>
      ({
        fillRect() {},
        drawImage: (_: unknown, ...box: number[]) => void drawn.push(box),
        getImageData: () => ({ data: pixel }),
      }) as never,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done, type) => done(new Blob(["klein"], { type })));
  const photo = new File(["x"], "foto.jpg", { type: "image/jpeg" });

  expect(await (await preparePhoto(photo)).text()).toBe("klein");
  expect(drawn).toEqual([[0, 0, 2048, 1536]]);
  expect(close).toHaveBeenCalledOnce();

  // Ein Browser, der zum Schutz der Privatsphäre Rauschen liefert, darf das Foto nicht verfälschen
  pixel = [255, 255, 255, 255];
  expect(await preparePhoto(photo)).toBe(photo);
  pixel = [20, 120, 220, 255];

  // Auch kleine werden umgerechnet, sonst behielten sie den Aufnahmeort. Vergrößert wird nicht
  Object.assign(size, { width: 1200, height: 900 });
  expect(await (await preparePhoto(photo)).text()).toBe("klein");
  expect(drawn.at(-1)).toEqual([0, 0, 1200, 900]);
  // HEIC nimmt der Server nicht an, lesen kann es mancher Browser trotzdem
  expect((await preparePhoto(new File(["x"], "foto.heic", { type: "image/heic" }))).type).toBe("image/jpeg");

  Object.assign(size, { width: 200, height: 900 });
  await expect(preparePhoto(photo)).rejects.toMatchObject({ code: "image-too-small" });

  vi.stubGlobal("createImageBitmap", vi.fn(async () => Promise.reject(new Error("unlesbar"))));
  expect(await preparePhoto(photo)).toBe(photo);
  await expect(preparePhoto(new File(["x"], "foto.heic", { type: "image/heic" }))).rejects.toMatchObject({ code: "unsupported-image" });
  vi.restoreAllMocks();
});

/** Beantwortet POST /ideas erst auf Zuruf. */
const holdIdeas = () => {
  const bodies: unknown[] = [];
  let answer!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (!String(url).endsWith("/ideas")) return Response.json(config);
      bodies.push(JSON.parse(String(init?.body)));
      return new Promise<Response>((resolve) => (answer = resolve));
    }),
  );
  return { bodies, answer: (body: unknown, status = 200) => act(async () => answer(Response.json(body, { status }))) };
};
const MATCHING = ["Nah an die Rosen", "Von rechts", "Platz links", "Von oben"];

test("Passende Ideen laden schon beim Vorschlag und sind beim Weitergehen eingeplant", async () => {
  saveSession({});
  const ideas = holdIdeas();
  const seen = await renderHook();
  expect(ideas.bodies).toEqual([{ kind: "variants", assetId: "bild", locale: "de" }]);
  await ideas.answer({ ideas: MATCHING });
  await act(async () => seen.studio.approve());
  expect(seen.studio.state.shots.map(({ text }) => text)).toEqual(MATCHING.slice(0, 3));
  expect([seen.studio.pendingIdeas, seen.studio.ideas]).toEqual([0, MATCHING]);

  // Wer alle entfernt, bekommt sie beim nächsten Mal nicht wieder hingestellt
  for (const { id } of seen.studio.state.shots) await act(async () => seen.studio.removeShot(id));
  await act(async () => seen.studio.goTo(2));
  await act(async () => seen.studio.approve());
  expect(seen.studio.state.shots).toEqual([]);
  expect(ideas.bodies).toHaveLength(1);
});

test("Wer schneller ist als die Ideen, sieht Platzhalter, Eigenes bleibt erhalten", async () => {
  saveSession({});
  const ideas = holdIdeas();
  let seen!: Studio;
  const Probe = () => {
    seen = useStudio();
    return null;
  };
  const { studio } = await render(<ImageStudio {...props} components={{ Stepper: Probe }} />);
  await act(async () => seen.approve());
  expect(studio.querySelectorAll("[part~=tile-idea]")).toHaveLength(3);
  expect(studio.querySelector("[part~=heading-lead]")?.textContent).toBe(strings.de.findingIdeas);
  expect(studio.querySelector<HTMLButtonElement>("[part~=button-primary]")!.disabled).toBe(true);
  await act(async () => void seen.addShot("Meine Idee"));
  await ideas.answer({ ideas: MATCHING });
  expect(studio.querySelectorAll("[part~=tile-idea]")).toHaveLength(0);
  expect(seen.state.shots.map(({ text }) => text)).toEqual(["Meine Idee", ...MATCHING.slice(0, 3)]);
  expect([...studio.querySelectorAll("[part~=suggestion]")].map((item) => item.textContent)).toEqual(["+ Von oben"]);
});

test("Nach dem Neuladen kommen ausstehende Ideen nach, bei einem Ausfall die festen", async () => {
  saveSession({ step: 3, approvedId: "v1", awaitingIdeas: true });
  const ideas = holdIdeas();
  const seen = await renderHook();
  expect(seen.studio.pendingIdeas).toBe(3);
  await ideas.answer({ error: "busy" }, 503);
  expect(seen.studio.state.shots.map(({ text }) => text)).toEqual(strings.de.variantIdeas.slice(0, 3));
  expect(seen.studio.error).toBeNull();
});

test("Eigene Ideen des Hosts gelten ohne Nachfrage beim Server", async () => {
  saveSession({});
  const ideas = holdIdeas();
  let studio!: Studio;
  const text = { variantIdeas: ["Im Schaufenster"] };
  const Probe = () => {
    studio = useImageStudio({ ...props, text });
    return null;
  };
  await act(async () => root.render(<Probe />));
  await act(async () => studio.approve());
  expect(studio.state.shots.map((shot) => shot.text)).toEqual(["Im Schaufenster"]);
  expect(ideas.bodies).toEqual([]);
});

test("Zum Foto kommen Vorschläge für den besonderen Wunsch, jeder ergänzt das Feld", async () => {
  saveSession({ step: 1, versions: [] });
  const ideas = holdIdeas();
  const { studio } = await render(<ImageStudio {...props} />);
  const wish = () => studio.querySelector("textarea")!.value;
  const offered = () => [...studio.querySelectorAll<HTMLButtonElement>("button[part~=suggestion]")];
  expect(ideas.bodies).toEqual([{ kind: "wishes", assetId: "foto", locale: "de" }]);
  expect(studio.querySelectorAll("[part~=suggestion-pending]")).toHaveLength(2);

  await ideas.answer({ ideas: ["Etikett weglassen", "Kerzen brennen"] });
  expect(studio.querySelectorAll("[part~=suggestion-pending]")).toHaveLength(0);
  expect(wish()).toBe("");
  await act(async () => offered()[0]!.click());
  expect([wish(), offered().map((item) => item.textContent)]).toEqual(["Etikett weglassen", ["+ Kerzen brennen"]]);
  await act(async () => offered()[0]!.click());
  expect([wish(), offered()]).toEqual(["Etikett weglassen, Kerzen brennen", []]);
});

test("Ohne Vorschläge vom Server bleibt das Wunschfeld leer und ohne Meldung", async () => {
  saveSession({ step: 1, versions: [] });
  const ideas = holdIdeas();
  const { studio } = await render(<ImageStudio {...props} />);
  await ideas.answer({ error: "budget-exceeded" }, 429);
  expect(studio.querySelector("[part~=suggestions]")).toBeNull();
  expect(studio.querySelector("[part~=error]")).toBeNull();
});

test("Nach Wünschen wird nur gefragt, wenn das Feld da ist und der Host keine vorgibt", async () => {
  saveSession({ step: 1, versions: [] });
  const ideas = holdIdeas();
  await render(<ImageStudio {...props} features={{ wish: false }} />);
  await act(async () => root.render(null));
  const { studio } = await render(<ImageStudio {...props} text={{ wishIdeas: ["Mit Karte"] }} />);
  expect(studio.querySelector("[part~=suggestion]")?.textContent).toBe("+ Mit Karte");
  expect(ideas.bodies).toEqual([]);
});

test("Der Vorschlag lässt sich schon während des Hochladens erstellen", async () => {
  const requests = holdUploads();
  const jobs = holdJobs();
  const seen = await renderHook();
  await act(async () => void seen.studio.choosePhoto(new File(["x"], "foto.jpg", { type: "image/jpeg" })));
  await act(async () => requests[0]!.upload.onprogress!({ lengthComputable: true, loaded: 1, total: 4 }));
  expect(seen.studio.upload?.progress).toBe(0.25);

  await act(async () => void seen.studio.propose());
  expect([seen.studio.state.step, jobs.bodies.length]).toEqual([2, 0]);
  await act(async () => {
    requests[0]!.status = 204;
    requests[0]!.onload!();
  });
  expect(jobs.bodies).toMatchObject([{ task: "proposal", photoAssetId: "neu" }]);
  await jobs.accept();
  expect(seen.studio.state).toMatchObject({ step: 2, photoAssetId: "neu", versions: [{ jobId: "job" }] });

  // Scheitert der Upload, geht es mit der Meldung zurück zu Schritt 1
  await act(async () => seen.studio.reset());
  await act(async () => void seen.studio.choosePhoto(new File(["x"], "foto.jpg", { type: "image/jpeg" })));
  await act(async () => void seen.studio.propose());
  await act(async () => {
    requests[1]!.status = 500;
    requests[1]!.onload!();
  });
  expect([seen.studio.state.step, seen.studio.error, jobs.bodies.length]).toEqual([1, "internal", 1]);
});

test("Ein eigener Hintergrund ist sofort gewählt und gilt auch für den nächsten Durchlauf", async () => {
  const requests = holdUploads();
  const finishUpload = (i: number, status: number) =>
    act(async () => {
      requests[i]!.status = status;
      requests[i]!.onload!();
    });
  const jobs = holdJobs();
  const image = new File(["x"], "wand.jpg", { type: "image/jpeg" });
  saveSession({ step: 1, versions: [], lookId: "hell" });
  const seen = await renderHook();

  // Scheitert der Upload, ist wieder die vorige Stimmung gewählt
  await act(async () => void seen.studio.chooseBackground(image));
  expect(seen.studio.state.lookId).toBe("own");
  expect(seen.studio.lookUrl("own")).toBe(seen.studio.backgroundUpload!.previewUrl);
  await finishUpload(0, 500);
  expect([seen.studio.state.lookId, seen.studio.error, seen.studio.backgroundUpload]).toEqual(["hell", "internal", null]);

  // Der Auftrag wartet auf den Hintergrund
  await act(async () => void seen.studio.chooseBackground(image));
  await act(async () => void seen.studio.propose());
  expect([seen.studio.state.step, jobs.bodies.length]).toEqual([2, 0]);
  await finishUpload(1, 204);
  expect(jobs.bodies).toMatchObject([{ task: "proposal", photoAssetId: "foto", lookId: "own", backgroundAssetId: "neu" }]);
  await jobs.accept();

  await act(async () => seen.studio.reset());
  expect(seen.studio.state).toMatchObject({ step: 1, versions: [], lookId: "own", backgroundAssetId: "neu" });
});

test("Der eigene Hintergrund steht bei den Stimmungen und lässt sich abschalten", async () => {
  saveSession({ step: 1, lookId: "own", backgroundAssetId: "wand" });
  const { studio } = await render(<ImageStudio {...props} />);
  const tile = studio.querySelector("[part~=look-own]")!;
  expect(tile.getAttribute("aria-pressed")).toBe("true");
  expect(tile.querySelector("img")?.getAttribute("src")).toBe("/api/assets/wand?w=1200");
  await act(async () => studio.querySelector<HTMLButtonElement>("[part~=look]")!.click());
  expect(tile.getAttribute("aria-pressed")).toBe("false");
  await act(async () => (tile as HTMLButtonElement).click());
  expect(tile.getAttribute("aria-pressed")).toBe("true");

  // Ohne die Funktion gilt wieder die erste Stimmung
  const view = await render(<ImageStudio {...props} features={{ ownBackground: false }} />);
  expect(view.studio.querySelector("[part~=look-own]")).toBeNull();
  expect(view.studio.querySelector("[part~=look]")!.getAttribute("aria-pressed")).toBe("true");
});

test("Ein Bild auf der Hintergrund-Kachel ersetzt nicht das Produktfoto", async () => {
  holdUploads();
  holdJobs();
  saveSession({ step: 1, versions: [] });
  let seen!: Studio;
  const Probe = () => {
    seen = useStudio();
    return null;
  };
  const { studio } = await render(<ImageStudio {...props} components={{ Stepper: Probe }} />);
  const drop = new Event("drop", { bubbles: true, cancelable: true });
  Object.assign(drop, { dataTransfer: { files: [new File(["x"], "wand.jpg", { type: "image/jpeg" })] } });
  await act(async () => void studio.querySelector("[part~=look-own]")!.dispatchEvent(drop));
  expect(seen.backgroundUpload).not.toBeNull();
  expect(seen.upload).toBeNull();
});

test("Schritt 1 nimmt ein Bild aus der Zwischenablage, Eingabefelder behalten ihr Einfügen", async () => {
  holdUploads();
  holdJobs();
  let seen!: Studio;
  const Probe = () => {
    seen = useStudio();
    return null;
  };
  const { studio } = await render(<ImageStudio {...props} components={{ Stepper: Probe }} />);
  const paste = async (target: EventTarget, type = "image/png") => {
    const event = new Event("paste", { bubbles: true, cancelable: true, composed: true });
    Object.assign(event, { clipboardData: { files: [new File(["x"], "image", { type })] } });
    await act(async () => void target.dispatchEvent(event));
    return event.defaultPrevented;
  };
  expect(await paste(document.body, "application/pdf")).toBe(false);
  expect(seen.upload).toBeNull();
  expect(await paste(document.body)).toBe(true);
  const first = seen.upload?.previewUrl;
  expect(first).toBeTruthy();

  // Im Wunschfeld bleibt das Foto, auf einem Button kommt das neue
  expect(await paste(studio.querySelector("textarea")!)).toBe(false);
  expect(seen.upload?.previewUrl).toBe(first);
  expect(await paste(studio.querySelector("[part~=look]")!)).toBe(true);
  expect(seen.upload?.previewUrl).not.toBe(first);

  // Ohne Foto und in den anderen Schritten passiert nichts
  await act(async () => seen.reset());
  await act(async () => seen.update({ withoutPhoto: true }));
  expect(await paste(document.body)).toBe(false);
  saveSession({});
  await act(async () => root.render(null));
  await render(<ImageStudio {...props} components={{ Stepper: Probe }} />);
  expect(seen.state.step).toBe(2);
  expect(await paste(document.body)).toBe(false);
});

test("Lässt sich auf dem Server rendern", () => {
  expect(renderToString(<ImageStudio {...props} />)).toContain("<div");
  expect(renderToString(<ImageStudio {...props} isolated={false} />)).toContain("is-root");
});

test("ein eigener Client ersetzt den HTTP-Weg, seine Fehler bekommen die passende Meldung", async () => {
  const client = {
    id: "trpc",
    config: vi.fn(async () => config),
    createUpload: vi.fn(async () => Promise.reject(new StudioClientError("budget-exceeded"))),
    startImages: vi.fn(),
    job: vi.fn(),
    sessions: vi.fn(),
    saveSession: vi.fn(),
    lookUrl: (id: string) => `/looks/${id}`,
    previewUrl: (id: string, width: number) => `/bilder/${id}?w=${width}`,
  } satisfies StudioClient;
  let studio: Studio | undefined;
  const Own = () => {
    studio = useImageStudio({ ...props, endpoint: client });
    return null;
  };
  await act(async () => root.render(<Own />));
  expect(fetch).not.toHaveBeenCalled();
  expect(studio!.previewUrl("a", 480)).toBe("/bilder/a?w=480");
  await act(async () => studio!.choosePhoto(new File(["x"], "x.png", { type: "image/png" })));
  expect(client.createUpload).toHaveBeenCalledWith({ contentType: "image/png", size: 1 });
  expect(studio!.error).toBe("budget-exceeded");
});

test("Ideen laufen über den eigenen Client, ohne die Funktion gelten die festen", async () => {
  const client: StudioClient = {
    id: "trpc",
    config: async () => config,
    createUpload: vi.fn(),
    startImages: vi.fn(),
    job: vi.fn(),
    sessions: vi.fn(),
    saveSession: vi.fn(),
    lookUrl: (id) => `/looks/${id}`,
    previewUrl: (id) => `/bilder/${id}`,
  };
  const request = { kind: "wishes", assetId: "foto", locale: "de" } as const;
  expect(await createApi(client).ideas(request)).toEqual({ ideas: [] });
  const ideas = vi.fn(async () => ({ ideas: ["Kerzen brennen"] }));
  expect(await createApi({ ...client, ideas }).ideas(request)).toEqual({ ideas: ["Kerzen brennen"] });
  expect(ideas).toHaveBeenCalledWith(request, expect.any(AbortSignal));
});
