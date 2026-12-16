import { c, hover, press, s } from "./styles.js";

const tint = (percent: number) => `color-mix(in oklab, var(--_text) ${percent}%, transparent)`;

/**
 * Seitenleiste. Ob sie neben dem Wizard Platz hat, entscheidet die Breite des Studios (is-frame), nicht die des
 * Fensters. Es gelten die Regeln aus styles.ts.
 */
export const sidebarCss = /* css */ `
${c("frame")} { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr); min-height: 0; }
${c("pane")} { container: is-root / inline-size; display: flex; flex-direction: column; min-height: 0; }
${c("sidebar")} { display: none; }
${c("runs-bar")} { padding: ${s(2.5)} ${s(3)} 0; }
${c("runs-count")} { min-width: 22px; padding: 1px 6px; border-radius: 999px; background: var(--_ground); font-size: var(--_font-smaller); text-align: center; }

${c("runs")} { display: flex; flex-direction: column; height: 100%; font-size: var(--_font-small); overflow: hidden; }
${c("run-new")} { flex: none; margin: ${s(3)}; }
${c("run-list")} { flex: 1; min-height: 72px; padding: 0 ${s(3)} ${s(3)}; overflow-y: auto; }
/* Schrumpft und scrollt nur, wenn das Studio sehr niedrig ist */
${c("run-footer")} { flex: 0 1 auto; padding: ${s(1.5)} ${s(3)}; border-top: var(--_line); overflow-y: auto; }
${c("run-items")} { display: grid; gap: 2px; }
${c("run")} { position: relative; display: flex; align-items: center; border-radius: var(--_radius-small); transition: background-color .15s; animation: is-appear .3s; }
${c("run")}:where(:hover) { background: ${tint(5)}; }
${c("run-current")} { background: ${tint(9)}; }
${c("run-open")} { flex: 1; display: flex; align-items: center; gap: ${s(2.5)}; padding: ${s(1.75)}; border-radius: inherit; text-align: start; }
${c("run-thumb")} { position: relative; display: grid; place-items: center; width: 44px; height: 44px; flex: none; border-radius: var(--_radius-small); overflow: hidden; background: ${tint(7)}; color: var(--_muted); }
${c("run-image")} { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; animation: is-appear .3s; }
${c("run-image")}:where([hidden]) { display: none; }
${c("run-text")} { display: grid; }
${c("run-title")} { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; line-height: 1.3; }
:where(${c("run-current")}) ${c("run-title")} { font-weight: 600; }
${c("run-status")} { overflow: hidden; color: var(--_muted); font-size: var(--_font-smaller); text-overflow: ellipsis; white-space: nowrap; }
${c("run-status-failed")} { color: var(--_danger); }
${c("run-status-fresh")} { color: var(--_text); font-weight: 600; }
${c("run-dot")} { display: inline-block; width: 8px; height: 8px; margin-inline-end: ${s(1.5)}; border-radius: 50%; background: var(--_accent); animation: is-pop .4s var(--_ease); }
${c("run-archive")} { display: grid; place-items: center; width: 40px; height: 44px; flex: none; border-radius: var(--_radius-small); color: var(--_muted); transition: color .15s, scale .18s var(--_ease); }
${c("run-archive")}${hover} { color: var(--_text); }
${c("run-archive")}${press} { scale: .9; }
:where(${c("run-archive")}) ${c("icon")} { width: 18px; height: 18px; }
${c("run-section-title")} { display: flex; width: 100%; align-items: center; gap: ${s(2)}; min-height: 40px; padding: ${s(1)} ${s(2)}; border-radius: var(--_radius-small); color: var(--_muted); font-weight: 600; text-align: start; }
${c("run-section-title")}:where(button:hover) { color: var(--_text); }
${c("run-section-current")} { background: ${tint(9)}; color: var(--_text); }
${c("run-section-icon")} { display: grid; transition: rotate .15s; }
:where(${c("run-section-title")}[aria-expanded="true"]) ${c("run-section-icon")} { rotate: 90deg; }
:where(${c("run-section-icon")}) ${c("icon")} { width: 16px; height: 16px; }
${c("run-section-count")} { font-size: var(--_font-smaller); }
:where(${c("run-section-title")}) ${c("spinner")} { width: 13px; height: 13px; margin-inline-start: auto; }
${c("run-section-body")} { max-height: min(260px, 36dvh); padding-bottom: ${s(1.5)}; overflow-y: auto; animation: is-rise .25s var(--_ease); }
${c("run-more")} { width: 100%; }
${c("run-note")} { padding: ${s(1.5)} ${s(2)}; color: var(--_muted); font-size: var(--_font-smaller); text-wrap: pretty; }
${c("run-note")}:where(:empty) { display: none; }

${c("dialog")}:where(:has(> ${c("drawer")})) { width: min(320px, calc(100vw - 48px)); height: 100dvh; max-height: none; margin: 0; border-radius: 0; --_away: -100% 0; }
${c("drawer")} { display: flex; flex-direction: column; align-items: start; height: 100%; padding-top: ${s(2)}; }
:where(${c("drawer")}) > ${c("button")} { margin-inline: ${s(2)}; }
:where(${c("drawer")}) > ${c("runs")} { flex: 1; width: 100%; min-height: 0; }

@container is-frame (min-width: 900px) {
  ${c("frame")} { grid-template-columns: 284px minmax(0, 1fr); background: linear-gradient(to right, var(--_ground) 283px, var(--_border) 283px 284px, transparent 284px); }
  /* contain: Eine lange Liste scrollt, statt das ganze Studio in die Länge zu ziehen */
  ${c("sidebar")} { position: sticky; top: 0; display: block; align-self: start; height: 100%; max-height: 100dvh; contain: size; }
  ${c("runs-bar")} { display: none; }
  /* So hoch wie die Leiste mit der Hauptaktion daneben, damit beide Linien auf einer Höhe liegen */
  ${c("run-footer")} { display: grid; align-content: safe center; min-height: calc(var(--_control-height) + ${s(6)} + var(--_border-width)); padding-block: ${s(1)}; }
  :where(${c("run-footer")}) ${c("run-section-title")} { min-height: 34px; }
  :where(${c("run-footer")}) > ${c("run-note")} { padding-block: 0 ${s(1)}; }
}
`;
