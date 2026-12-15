import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { defaultComponents, type StudioComponents } from "./components.js";
import { StudioContext } from "./context.js";
import { createSlot, type StudioClassNames } from "./slots.js";
import { override } from "./strings.js";
import { sidebarCss } from "./sidebar-styles.js";
import { css } from "./styles.js";
import { themeVariables, type StudioTheme } from "./theme.js";
import { useImageStudio, type StudioOptions } from "./useImageStudio.js";
import { Wizard } from "./Wizard.js";

export type ImageStudioProps = StudioOptions & {
  /** Farben, Formen, Schrift und Abstände. */
  theme?: StudioTheme;
  /** Eigene Komponenten. Außerhalb des Renderns anlegen, sonst verlieren sie bei jedem Rendern ihren Zustand. */
  components?: Partial<StudioComponents>;
  /** Zusätzliche Klassen je Element, z. B. von Tailwind. Klassen der App wirken nur mit isolated={false}. */
  classNames?: StudioClassNames;
  /** Zusätzliches CSS, das nach dem mitgelieferten gilt. Im Shadow Root der einzige Weg für eigene Komponenten. */
  css?: string;
  /**
   * true (Standard): Das Studio liegt in einem Shadow Root, CSS der App wirkt nicht hinein.
   * false: Es liegt normal im Dokument und kann Komponenten und Klassen der App verwenden.
   */
  isolated?: boolean;
  /** Das mitgelieferte CSS weglassen und alles selbst gestalten. */
  unstyled?: boolean;
  /** Das mitgelieferte CSS in diese @layer legen, damit z. B. Klassen von Tailwind 4 Vorrang haben. */
  cssLayer?: string;
  /** Für das äußere Element. Hier wirken auch Theme-Variablen wie --is-accent. */
  className?: string;
  style?: CSSProperties;
};

const BASE_CSS = css + sidebarCss;

export function ImageStudio({
  theme,
  components,
  classNames,
  css: ownCss,
  isolated = true,
  unstyled = false,
  cssLayer,
  className,
  style,
  ...options
}: ImageStudioProps) {
  const host = useRef<HTMLDivElement>(null);
  const [shadow, setShadow] = useState<ShadowRoot | null>(null);
  const studio = useImageStudio(options);
  const slot = createSlot(classNames);
  const allComponents = useMemo(() => override(defaultComponents, components), [components]);

  useIsomorphicLayoutEffect(() => {
    const element = host.current!;
    // Im Strict Mode läuft der Effekt zweimal, ein Shadow Root lässt sich aber nur einmal anlegen
    const root = isolated
      ? (element.shadowRoot ?? element.attachShadow({ mode: "open" }))
      : (element.getRootNode() as Document | ShadowRoot);
    const layer = cssLayer ?? (isolated ? "image-studio" : undefined);
    const base = layer ? `@layer ${layer} {${BASE_CSS}}` : BASE_CSS;
    const sheets = [unstyled ? "" : base, ownCss ?? ""].filter(Boolean).map((source) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(source);
      return sheet;
    });
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, ...sheets];
    if (isolated) setShadow(root as ShadowRoot);
    return () => {
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter((sheet) => !sheets.includes(sheet));
    };
  }, [isolated, unstyled, cssLayer, ownCss]);

  const content = (
    <StudioContext.Provider value={{ studio, components: allComponents, slot }}>
      <div {...slot("root")}>
        <Wizard />
      </div>
    </StudioContext.Provider>
  );
  return (
    <div
      // Ein Shadow Root lässt sich nicht entfernen, der Wechsel braucht ein neues Element
      key={String(isolated)}
      ref={host}
      className={className}
      style={{ ...FRAME, ...themeVariables(theme), ...style }}
    >
      {isolated ? shadow && createPortal(content, shadow) : content}
    </div>
  );
}

/** Als Raster füllt das Studio auch eine vom Host vorgegebene Höhe aus. */
const FRAME: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  minHeight: "var(--is-min-height, 640px)",
};

const useIsomorphicLayoutEffect: typeof useLayoutEffect =
  typeof window === "undefined" ? () => {} : useLayoutEffect;
