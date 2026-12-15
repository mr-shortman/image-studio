import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { Locale, StudioResult } from "../contract/index.js";
import { strings } from "./strings.js";
import type { StudioErrorCode } from "./api.js";
import { sidebarCss } from "./sidebar-styles.js";
import { Studio } from "./Studio.js";
import { css } from "./styles.js";

export type ImageStudioProps = {
  /** Adresse des Server-Handlers, z. B. "/api/image-studio". */
  endpoint: string;
  locale?: Locale;
  /** Die Seitenleiste zeigt nur Durchläufe mit derselben id. */
  product?: { id?: string };
  defaultLook?: string;
  /** Seitenleiste mit allen Durchläufen. false blendet sie aus, es geht dann mit dem letzten Durchlauf weiter. */
  sidebar?: boolean;
  /** Der Nutzer übernimmt ein oder mehrere Bilder. Ein zurückgegebenes Promise hält den Button im Ladezustand. */
  onSelect: (results: StudioResult[]) => void | Promise<void>;
  onError?: (error: { code: StudioErrorCode }) => void;
  className?: string;
  /** Auch der Ort für Theme-Variablen wie --is-accent. */
  style?: CSSProperties;
};

/**
 * Rendert das Studio in einen Shadow Root. Styles der Host-App wirken nicht hinein und umgekehrt,
 * nur CSS-Variablen und geerbte Eigenschaften wie die Schrift kommen durch.
 */
export function ImageStudio({ className, style, ...props }: ImageStudioProps) {
  const host = useRef<HTMLDivElement>(null);
  const [root, setRoot] = useState<ShadowRoot | null>(null);

  useIsomorphicLayoutEffect(() => {
    const element = host.current!;
    // Im Strict Mode läuft der Effekt zweimal, ein Shadow Root lässt sich aber nur einmal anlegen
    const shadow = element.shadowRoot ?? element.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css + sidebarCss);
    shadow.adoptedStyleSheets = [sheet];
    setRoot(shadow);
  }, []);

  return (
    <div ref={host} className={className} style={{ display: "block", minHeight: 560, ...style }}>
      {root && createPortal(<Studio {...props} text={strings[props.locale ?? "de"]} />, root)}
    </div>
  );
}

const useIsomorphicLayoutEffect: typeof useLayoutEffect =
  typeof window === "undefined" ? () => {} : useLayoutEffect;
