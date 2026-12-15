import { StrictMode, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import type { StudioResult } from "image-studio/react";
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
    <main>
      <header>
        <h1>Produktbilder</h1>
        <nav>
          {Object.entries(EXAMPLES).map(([id, { label }]) => (
            <a key={id} href={`?ui=${id}`} aria-current={id === active ? "page" : undefined}>
              {label}
            </a>
          ))}
        </nav>
      </header>
      <div className="editor">
        {/* Hier speichert eine echte App die Bilder am Produkt */}
        <Studio onSelect={(results) => console.info("Übernommen:", results)} />
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
