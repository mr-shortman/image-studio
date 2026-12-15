// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EMPTY_STATE, type Session, type SessionState, type StudioConfig, type StudioResult } from "../src/contract/index.js";
import { ImageStudio, defaultComponents, useImageStudio, useStudio, type ImageStudioProps, type Studio } from "../src/react/index.js";
import { mergeText, strings } from "../src/react/strings.js";
import { themeVariables } from "../src/react/theme.js";

const config: StudioConfig = {
  contractVersion: 5,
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
  await click("[part~=format]", "16:9");
  await click("[part~=dialog] [part~=button-primary]", "Zuschneiden");

  expect(bodies).toMatchObject([{ task: "crop", baseAssetId: "bild", aspectRatio: "16:9", sessionId: ID, texts: [""] }]);
  // Der Dialog ist zu, sein Inhalt blendet noch aus
  expect(studio.querySelector("dialog[open]")).toBeNull();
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

test("Lässt sich auf dem Server rendern", () => {
  expect(renderToString(<ImageStudio {...props} />)).toContain("<div");
  expect(renderToString(<ImageStudio {...props} isolated={false} />)).toContain("is-root");
});
