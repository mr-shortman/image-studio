import { StrictMode, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import type { StudioResult } from "@kalendium/image-studio/react";
import { AppComponents } from "./AppComponents";
import { Headless } from "./Headless";
import { Standard } from "./Standard";
import { Themed } from "./Themed";
import "./host.css";

export type ExampleProps = { onSelect: (results: StudioResult[]) => void };

const EXAMPLES: Record<string, { label: string; Studio: ComponentType<ExampleProps> }> = {
  standard: { label: "Standard", Studio: Standard },
  theme: { label: "Theme und Texte", Studio: Themed },
  komponenten: { label: "Komponenten der App", Studio: AppComponents },
  eigen: { label: "Eigene Oberfläche", Studio: Headless },
};

function App() {
  const active = new URLSearchParams(location.search).get("ui") ?? "standard";
  const { Studio } = EXAMPLES[active] ?? EXAMPLES.standard!;
  return (
    <>
      <main className="editor">
        {/* Hier speichert eine echte App die Bilder am Produkt */}
        <Studio onSelect={(results) => console.info("Übernommen:", results)} />
      </main>
      <DemoMenu active={active} />
    </>
  );
}

/** Wechselt zwischen den Beispielen. Schwebt über dem Editor und gehört nicht zum Studio. */
function DemoMenu({ active }: { active: string }) {
  return (
    <>
      <button type="button" className="demo-trigger" popoverTarget="demo-menu" aria-label="Beispiel wechseln">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m12 4 8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4" />
        </svg>
      </button>
      <nav id="demo-menu" className="demo-menu" popover="auto" aria-label="Beispiele">
        {Object.entries(EXAMPLES).map(([id, { label }]) => (
          <a key={id} href={`?ui=${id}`} aria-current={id === active ? "page" : undefined}>
            {label}
          </a>
        ))}
      </nav>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
