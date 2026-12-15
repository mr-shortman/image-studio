// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { StudioConfig, StudioResult } from "../src/contract/index.js";
import { ImageStudio, defaultComponents, useImageStudio, useStudio, type ImageStudioProps, type Studio } from "../src/react/index.js";
import { mergeText, strings } from "../src/react/strings.js";
import { themeVariables } from "../src/react/theme.js";

const config: StudioConfig = {
  contractVersion: 2,
  looks: [
    { id: "warm", version: 1, label: { de: "Warm", en: "Warm" } },
    { id: "hell", version: 1, label: { de: "Hell", en: "Bright" } },
  ],
  limits: { maxVariants: 8, maxUploadBytes: 1, maxTextLength: 500 },
  demo: false,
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

/** Eine begonnene Sitzung mit einem fertigen Vorschlag. */
const saveSession = (change: object) => {
  const version = { id: "v1", text: "", jobId: "j", index: 0, variant: { status: "done", result } };
  const state = { step: 2, photoAssetId: "foto", withoutPhoto: false, aspectRatio: "1:1", text: "", versions: [version] };
  sessionStorage.setItem("image-studio:2:/api:", JSON.stringify({ ...state, shots: [], selected: [], ...change }));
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

test("Lässt sich auf dem Server rendern", () => {
  expect(renderToString(<ImageStudio {...props} />)).toContain("<div");
  expect(renderToString(<ImageStudio {...props} isolated={false} />)).toContain("is-root");
});
