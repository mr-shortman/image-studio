import type { CSSProperties } from "react";

/**
 * Aussehen des Studios. Jeder Wert ist beliebiges CSS, auch eine Variable der App: { accent: "var(--primary)" }.
 * Im Stylesheet der App heißen dieselben Werte --is-accent, --is-on-accent, --is-radius-control usw.
 */
export type StudioTheme = {
  /** Hell, dunkel oder wie die App. Ohne Angabe gilt das color-scheme der App. */
  colorScheme?: "light" | "dark" | "light dark";

  /** Hauptaktion, Auswahl und aktiver Schritt. */
  accent?: string;
  /** Schrift auf accent. */
  onAccent?: string;
  text?: string;
  /** Nebentexte. */
  muted?: string;
  /** Hintergrund des Studios. */
  surface?: string;
  /** Abgesetzte Flächen, z. B. die Ablage für Fotos. */
  ground?: string;
  border?: string;
  danger?: string;
  warning?: string;
  warningGround?: string;
  /** Fläche hinter der Großansicht. */
  backdrop?: string;
  /** Rahmen um das Element mit Tastaturfokus. */
  focus?: string;

  /** Bilder und Flächen. */
  radius?: string;
  /** Außenrahmen des Studios. */
  radiusFrame?: string;
  /** Eingabefelder und kleine Bilder. */
  radiusSmall?: string;
  /** Buttons, Vorschläge und Formatwahl. */
  radiusControl?: string;
  borderWidth?: string;
  /** Schatten schwebender Elemente. */
  shadow?: string;

  font?: string;
  fontHeading?: string;
  /** Grundgröße. Alle kleineren Texte leiten sich davon ab. */
  fontSize?: string;
  headingSize?: string;
  headingWeight?: string | number;
  /** Schriftstärke der Buttons. */
  controlWeight?: string | number;

  /** Grundeinheit aller Abstände, Standard 4px. Kleiner wirkt dichter. */
  space?: string;
  controlHeight?: string;
  minHeight?: string;
  /** Größte Höhe des Bildes in Schritt 1 und 2. */
  stageHeight?: string;
};

export function themeVariables(theme: StudioTheme = {}): CSSProperties {
  return Object.fromEntries(
    Object.entries(theme)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => [`--is-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`, String(value)]),
  ) as CSSProperties;
}
