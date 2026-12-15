import { ImageStudio, useStudio, type StudioComponents } from "@kalendium/image-studio/react";
import type { ExampleProps } from "./main";

// Außerhalb des Renderns angelegt, damit die Komponenten ihren Zustand behalten
const components: Partial<StudioComponents> = {
  // Der Button der App. Ihr CSS gilt, weil das Studio hier nicht im Shadow Root liegt
  Button: ({ tone = "plain", busy, className = "", part: _part, ...props }) => (
    <button
      type="button"
      {...props}
      className={`app-button app-button-${tone} ${className}`}
      disabled={props.disabled || busy}
    />
  ),
  Stepper: ({ steps }) => {
    const current = steps.find((step) => step.status === "current")!;
    return (
      <p className="app-progress">
        Schritt {current.step} von {steps.length}: <b>{current.label}</b>
      </p>
    );
  },
  // Ein Baustein, der den Zustand des Studios selbst liest
  LookPicker: () => {
    const { text, config, state, update, locale } = useStudio();
    return (
      <label className="app-field">
        {text.look}
        <select value={state.lookId} onChange={(event) => update({ lookId: event.target.value })}>
          {config!.looks.map((look) => (
            <option key={look.id} value={look.id}>
              {look.label[locale]}
            </option>
          ))}
        </select>
      </label>
    );
  },
};

/** Das Studio im Dokument der App, mit ihren Komponenten, Klassen und Variablen. */
export function AppComponents({ onSelect }: ExampleProps) {
  return (
    <ImageStudio
      isolated={false}
      endpoint="/api/image-studio"
      product={{ id: "komponenten" }}
      theme={{ accent: "var(--app-accent)", onAccent: "#fff", radius: "8px", radiusControl: "8px" }}
      classNames={{ root: "app-card", "heading-title": "app-title" }}
      cssLayer="image-studio"
      components={components}
      onSelect={onSelect}
    />
  );
}
