import type { StudioSlot } from "./slots.js";

/** Vielfaches der Grundeinheit für Abstände (Standard 4px). */
export const s = (n: number) => `calc(var(--_space) * ${n})`;
/** Meldet einen Tippfehler im Namen schon beim Übersetzen. */
export const c = (name: StudioSlot) => `.is-${name}`;
export const hover = ":where(:hover:not(:disabled))";

/**
 * Läuft im Shadow Root und ohne ihn im Dokument der App. Deshalb gilt:
 * - Nur Klassen aus slots.ts, keine Elemente. Sonst träfe es auch fremde Komponenten.
 * - Jeder Selektor zählt höchstens eine Klasse, den Rest fasst :where(). So genügt dem Host eine eigene Klasse.
 * - Werte kommen aus den --is-Variablen, siehe theme.ts. Intern heißen sie --_, um keine der App zu überschreiben.
 */
export const css = /* css */ `
${c("root")} {
  color-scheme: var(--is-color-scheme, inherit);
  --_accent: var(--is-accent, light-dark(#1b1b19, #f1f1ee));
  --_on-accent: var(--is-on-accent, light-dark(#ffffff, #1b1b19));
  --_text: var(--is-text, light-dark(#1b1b19, #f1f1ee));
  --_muted: var(--is-muted, light-dark(#6a6a64, #a5a59e));
  --_surface: var(--is-surface, light-dark(#ffffff, #191918));
  --_ground: var(--is-ground, light-dark(#f5f5f3, #232321));
  --_border: var(--is-border, light-dark(#e2e2de, #373734));
  --_danger: var(--is-danger, light-dark(#b3261e, #ff9a92));
  --_warning: var(--is-warning, light-dark(#7d4e00, #f0c274));
  --_warning-ground: var(--is-warning-ground, light-dark(#fdf3e0, #33290f));
  --_focus: var(--is-focus, var(--_accent));
  --_radius: var(--is-radius, 14px);
  --_radius-frame: var(--is-radius-frame, calc(var(--_radius) * 1.4));
  --_radius-small: var(--is-radius-small, calc(var(--_radius) * .7));
  --_radius-control: var(--is-radius-control, 999px);
  --_border-width: var(--is-border-width, 1px);
  --_line: var(--_border-width) solid var(--_border);
  --_shadow: var(--is-shadow, 0 2px 12px rgb(0 0 0 / .18));
  --_font-size: var(--is-font-size, 15px);
  --_font-small: calc(var(--_font-size) * .933);
  --_font-smaller: calc(var(--_font-size) * .867);
  --_control-weight: var(--is-control-weight, 550);
  --_control-height: var(--is-control-height, 42px);
  --_space: var(--is-space, 4px);
  --_ease: cubic-bezier(.2, .7, .2, 1);
}
.is-base {
  box-sizing: border-box; min-width: 0; margin: 0; padding: 0; border: 0; background: none; color: inherit;
  font: inherit; list-style: none;
}
.is-base:where(:focus-visible) { outline: 2px solid var(--_focus); outline-offset: 2px; }
.is-base:where(button) { cursor: pointer; touch-action: manipulation; }
.is-base:where(button:disabled) { cursor: not-allowed; }
.is-base:where(img) { display: block; max-width: 100%; }

${c("root")} {
  container: is-root is-frame / inline-size; display: flex; flex-direction: column;
  border: var(--_line); border-radius: var(--_radius-frame); background: var(--_surface); overflow: clip;
  color: var(--_text); font-family: var(--is-font, inherit); font-size: var(--_font-size); line-height: 1.45; text-align: start;
}
${c("error")} { color: var(--_danger); }
${c("icon")} { width: 20px; height: 20px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }

${c("message")} { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: ${s(5)}; padding: ${s(8)} ${s(5)}; text-align: center; }
${c("message-badge")} { display: grid; place-items: center; width: 56px; height: 56px; border-radius: 50%; background: var(--_accent); color: var(--_on-accent); animation: is-pop .4s var(--_ease); }
:where(${c("message-badge")}) ${c("icon")} { width: 28px; height: 28px; }
${c("message-actions")} { display: flex; flex-wrap: wrap; justify-content: center; gap: ${s(2)}; }

${c("button")} {
  display: inline-flex; align-items: center; justify-content: center; gap: ${s(2)}; min-height: var(--_control-height); padding: ${s(2)} ${s(4.5)};
  border: var(--_line); border-radius: var(--_radius-control); background: var(--_surface); font-weight: var(--_control-weight); white-space: nowrap;
  transition: background-color .15s, border-color .15s, opacity .15s;
}
${c("button-plain")}${hover} { background: var(--_ground); }
${c("button-primary")} { background: var(--_accent); border-color: var(--_accent); color: var(--_on-accent); }
${c("button-primary")}${hover} { background: color-mix(in oklab, var(--_accent) 86%, var(--_surface)); }
${c("button-quiet")} { border-color: transparent; background: none; color: var(--_muted); }
${c("button-quiet")}${hover} { color: var(--_text); background: var(--_ground); }
${c("button")}:where(:disabled) { opacity: .4; }
${c("button")}:where([aria-busy]) { opacity: .7; cursor: progress; }

${c("stepper")} { display: flex; justify-content: center; gap: ${s(1)}; padding: ${s(4)} ${s(3)} 0; }
${c("step")} { display: flex; align-items: center; }
:where(${c("step")} + ${c("step")})::before { content: ""; width: clamp(10px, 4cqi, 40px); height: var(--_border-width); background: var(--_border); }
${c("step-button")} { display: flex; align-items: center; gap: ${s(2)}; min-height: 40px; padding: ${s(1)} ${s(2.5)}; border-radius: var(--_radius-control); color: var(--_muted); font-size: var(--_font-small); }
${c("step-button")}:where(:disabled) { opacity: .65; }
${c("step-button")}${hover} { color: var(--_text); }
${c("step-dot")} { display: grid; place-items: center; width: 24px; height: 24px; border: var(--_line); border-radius: 50%; font-size: var(--_font-smaller); font-variant-numeric: tabular-nums; }
:where(${c("step-dot")}) ${c("icon")} { width: 14px; height: 14px; stroke-width: 2.6; }
:where(${c("step-current")}) ${c("step-button")} { color: var(--_text); font-weight: 600; }
:where(${c("step-current")}) ${c("step-dot")} { background: var(--_accent); border-color: var(--_accent); color: var(--_on-accent); }
:where(${c("step-done")}) ${c("step-dot")} { border-color: var(--_text); color: var(--_text); }

${c("body")} { flex: 1; display: flex; flex-direction: column; align-items: center; gap: ${s(5)}; width: 100%; padding: ${s(6)} ${s(5)} ${s(7)}; }
${c("heading")} { text-align: center; }
${c("heading-title")} { font-family: var(--is-font-heading, inherit); font-size: var(--is-heading-size, clamp(21px, 3.4cqi, 28px)); font-weight: var(--is-heading-weight, 600); line-height: 1.2; letter-spacing: -.015em; text-wrap: balance; }
${c("heading-title")}:focus { outline: none; }
${c("heading-lead")} { margin-top: ${s(1.5)}; color: var(--_muted); text-wrap: balance; }

${c("dropzone")} {
  flex: 1; display: grid; place-content: center; justify-items: center; gap: ${s(3.5)}; width: 100%; max-width: 760px; min-height: 320px; padding: ${s(6)};
  border: 1.5px dashed var(--_border); border-radius: var(--_radius); background: var(--_ground); text-align: center; transition: border-color .15s;
}
${c("dropzone")}:where(:hover), ${c("dropzone-active")} { border-color: var(--_accent); }
:where(${c("dropzone")}) > ${c("icon")} { width: 36px; height: 36px; stroke-width: 1.4; color: var(--_muted); }
${c("without-photo")} { margin-top: ${s(-2)}; }

${c("setup")} { display: grid; gap: ${s(6)}; width: 100%; max-width: 860px; }
${c("source")} { position: relative; align-self: start; border: 1.5px solid transparent; border-radius: var(--_radius); overflow: hidden; background: var(--_ground); }
${c("source-active")} { border-color: var(--_accent); }
${c("source-image")} { width: 100%; max-height: 440px; object-fit: cover; }
${c("source-caption")} { position: absolute; inset: auto 0 12px; display: flex; justify-content: center; }
${c("describe")} { display: grid; align-content: start; justify-items: start; gap: ${s(2)}; }
${c("choices")} { display: grid; align-content: start; gap: ${s(5.5)}; }
${c("field")} { display: block; }
${c("field-label")} { display: block; margin-bottom: ${s(2.5)}; font-size: var(--_font-small); font-weight: 600; }
${c("field-hint")} { font-size: var(--_font-smaller); font-weight: 400; color: var(--_muted); }
${c("input")}, ${c("textarea")} {
  display: block; width: 100%; padding: ${s(2.75)} ${s(3.5)}; border: var(--_line); border-radius: var(--_radius-small); background: var(--_surface); resize: none;
}
${c("input")}:where(:focus-visible), ${c("textarea")}:where(:focus-visible) { outline: 2px solid var(--_focus); outline-offset: -1px; }
${c("input")}::placeholder, ${c("textarea")}::placeholder { color: var(--_muted); opacity: 1; }
${c("looks")} { display: grid; grid-template-columns: repeat(auto-fit, minmax(84px, 1fr)); gap: ${s(2.5)}; }
${c("look")} { display: grid; gap: ${s(1.5)}; font-size: var(--_font-small); text-align: center; color: var(--_muted); }
${c("look-image")} { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: var(--_radius-small); outline: 1px solid var(--_border); outline-offset: -1px; }
${c("look")}:where(:hover) { color: var(--_text); }
${c("look-selected")} { color: var(--_text); font-weight: 600; }
:where(${c("look-selected")}) ${c("look-image")} { outline: 2.5px solid var(--_accent); outline-offset: 2px; }
${c("formats")} { display: flex; gap: ${s(1)}; padding: ${s(1)}; border-radius: var(--_radius-control); background: var(--_ground); }
${c("format")} { flex: 1; display: flex; align-items: center; justify-content: center; gap: ${s(1.5)}; min-height: calc(var(--_control-height) - 6px); padding: ${s(1)}; border-radius: var(--_radius-control); font-size: var(--_font-small); color: var(--_muted); }
${c("format-selected")} { background: var(--_surface); color: var(--_text); font-weight: 600; box-shadow: 0 1px 3px rgb(0 0 0 / .14); }
${c("format-shape")} { border: 1.5px solid currentColor; border-radius: 2px; }

${c("stage")} {
  position: relative; width: min(100%, 720px, calc(var(--is-stage-height, clamp(260px, 56vh, 640px)) * var(--_ratio))); aspect-ratio: var(--_ratio);
  border-radius: var(--_radius); overflow: hidden; background: var(--_ground);
}
${c("stage-image")} { width: 100%; height: 100%; object-fit: cover; }
${c("stage-image-contained")} { object-fit: contain; }
${c("photo")} { opacity: 0; transition: opacity .45s var(--_ease), outline-color .15s; }
${c("photo-loaded")} { opacity: 1; }
${c("waiting")} { animation: is-breathe 2.2s ease-in-out infinite alternate; }
${c("waiting-still")} { animation: none; opacity: .35; }
@keyframes is-breathe { from { opacity: .9; } to { opacity: .5; } }
@keyframes is-pop { from { scale: .6; opacity: 0; } }
@keyframes is-spin { to { rotate: 360deg; } }
${c("status")} {
  display: inline-flex; align-items: center; gap: ${s(2.25)}; padding: ${s(2.25)} ${s(4)}; border-radius: var(--_radius-control); background: var(--_surface);
  font-size: var(--_font-small); font-weight: var(--_control-weight); box-shadow: var(--_shadow);
}
:where(${c("stage")}, ${c("tile-frame")}) ${c("status")} { position: absolute; top: 50%; left: 50%; translate: -50% -50%; width: max-content; max-width: calc(100% - 16px); text-align: start; line-height: 1.25; }
${c("spinner")} { width: 16px; height: 16px; flex: none; border: 2px solid var(--_border); border-top-color: var(--_accent); border-radius: 50%; animation: is-spin .9s linear infinite; }
${c("compare")} {
  position: absolute; left: 12px; bottom: 12px; display: grid; width: clamp(72px, 20%, 108px); padding: 3px; border-radius: var(--_radius-small);
  background: var(--_surface); box-shadow: var(--_shadow); font-size: calc(var(--_font-size) * .8); text-align: center; transition: scale .2s var(--_ease);
}
${c("compare")}:where(:hover) { scale: 1.04; }
${c("compare-image")} { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: max(0px, var(--_radius-small) - 3px); }
${c("compare-label")} { padding: 4px 2px 2px; }

${c("editor")} { display: grid; justify-items: center; gap: ${s(5)}; width: 100%; max-width: 980px; }
${c("side")} { display: grid; align-content: center; gap: ${s(5.5)}; width: 100%; max-width: 560px; transition: opacity .3s; }
${c("side-idle")} { opacity: .35; }
${c("notice")} { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: ${s(2.5)} ${s(4)}; width: 100%; padding: ${s(3)} ${s(4)}; border-radius: var(--_radius-small); background: var(--_warning-ground); color: var(--_warning); font-size: var(--_font-small); }
${c("notice-label")} { font-weight: 700; }
:where(${c("notice")}) ${c("button")} { color: var(--_text); }
${c("use-only")} { justify-self: start; margin-inline-start: ${s(-4.5)}; }
${c("versions")} { display: grid; gap: ${s(2)}; }
${c("versions-label")}, ${c("refine-label")} { font-size: var(--_font-small); font-weight: 600; }
${c("versions-list")} { display: flex; gap: ${s(2)}; padding: 3px; overflow-x: auto; }
${c("version")} { flex: none; width: 52px; border-radius: var(--_radius-small); }
${c("version-image")} { width: 52px; height: 52px; object-fit: cover; border-radius: var(--_radius-small); opacity: .6; }
${c("version-selected")} { outline: 2px solid var(--_accent); outline-offset: 1px; }
:where(${c("version-selected")}, ${c("version")}:hover) ${c("version-image")} { opacity: 1; }

${c("refine")} { display: grid; gap: ${s(3)}; }
${c("refine-row")} { display: flex; gap: ${s(1.5)}; padding: ${s(1.25)}; border: var(--_line); border-radius: var(--_radius-control); }
${c("refine-row")}:where(:has(> ${c("input")}:focus-visible)) { outline: 2px solid var(--_focus); outline-offset: -1px; }
:where(${c("refine-row")}) ${c("input")} { flex: 1; padding: ${s(1.5)} ${s(3.5)}; border: 0; background: none; outline: none; }
:where(${c("refine-row")}) ${c("button-plain")} { border-color: transparent; background: var(--_ground); }
${c("suggestions")} { display: flex; flex-wrap: wrap; justify-content: center; gap: ${s(2)}; }
:where(${c("refine")}) ${c("suggestions")} { justify-content: flex-start; }
${c("suggestion")} { min-height: calc(var(--_control-height) - 8px); padding: ${s(1.25)} ${s(3.5)}; border: var(--_line); border-radius: var(--_radius-control); font-size: var(--_font-small); color: var(--_muted); transition: color .15s, border-color .15s; }
${c("suggestion")}${hover} { color: var(--_text); border-color: var(--_muted); }
${c("suggestion")}:where(:disabled) { opacity: .5; }

${c("grid")} { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, max(150px, 21cqi)), 1fr)); gap: ${s(4.5)} ${s(3.5)}; width: 100%; max-width: 1080px; }
${c("tile")} { position: relative; display: grid; align-content: start; gap: ${s(2)}; width: 100%; font-size: var(--_font-small); text-align: start; }
${c("tile-label")} { color: var(--_muted); overflow-wrap: anywhere; }
${c("tile-warning")} { color: var(--_warning); font-size: var(--_font-smaller); }
${c("tile-error")} { color: var(--_danger); font-size: var(--_font-smaller); }
${c("tile-frame")} { position: relative; display: grid; place-items: center; width: 100%; aspect-ratio: var(--_ratio); border-radius: var(--_radius); overflow: hidden; background: var(--_ground); }
${c("tile-image")} { grid-area: 1 / 1; width: 100%; height: 100%; object-fit: cover; }
:where(${c("tile-frame")}) > ${c("button")} { grid-area: 1 / 1; z-index: 1; }
:where(${c("tile-selected")}) ${c("tile-frame")} { outline: 3px solid var(--_accent); outline-offset: 2px; }
${c("tile-tick")} { position: absolute; top: 10px; left: 10px; display: grid; place-items: center; width: 26px; height: 26px; border: 2px solid #fff; border-radius: 50%; background: rgb(0 0 0 / .25); box-shadow: 0 0 0 1px rgb(0 0 0 / .12); }
:where(${c("tile-selected")}) ${c("tile-tick")} { background: var(--_accent); color: var(--_on-accent); }
:where(${c("tile-tick")}) ${c("icon")} { width: 15px; height: 15px; stroke-width: 3; }
${c("tile-corner")} { position: absolute; top: 6px; right: 6px; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: var(--_surface); box-shadow: var(--_shadow); }
${c("tile-corners")} { position: absolute; top: 6px; right: 6px; display: grid; gap: ${s(1.5)}; }
:where(${c("tile-corners")}) ${c("tile-corner")} { position: static; }
:where(${c("tile-corner")}) ${c("icon")} { width: 17px; height: 17px; }
:where(${c("tile-planned")}, ${c("tile-add")}) ${c("tile-frame")} { border: 1.5px dashed var(--_border); background: none; }
:where(${c("tile-planned")}) ${c("tile-frame")} { cursor: text; }
:where(${c("tile-planned")}) ${c("tile-frame")}:where(:focus-within) { border: 1.5px solid var(--_accent); }
:where(${c("tile-planned")}) ${c("textarea")} { max-height: 100%; padding: ${s(3)} ${s(4.5)}; border: 0; background: none; outline: none; text-align: center; font-size: var(--_font-size); field-sizing: content; }
:where(${c("tile-planned")}) ${c("tile-corner")} { background: none; box-shadow: none; color: var(--_muted); }
:where(${c("tile-planned")}) ${c("tile-corner")}:where(:hover) { color: var(--_text); }
:where(${c("tile-add")}) ${c("tile-frame")} { gap: ${s(1.5)}; align-content: center; color: var(--_muted); transition: color .15s, border-color .15s; }
:where(${c("tile-add")}:hover:not(:disabled)) ${c("tile-frame")} { color: var(--_text); border-color: var(--_muted); }
${c("tile-add")}:where(:disabled) { opacity: .4; }

${c("actions")} { position: sticky; bottom: 0; z-index: 2; display: flex; align-items: center; gap: ${s(2)}; width: 100%; padding: ${s(3)} ${s(5)}; border-top: var(--_line); background: var(--_surface); }
${c("actions-hint")} { flex: 1; padding-inline: ${s(2)}; color: var(--_muted); font-size: var(--_font-small); text-align: end; }

${c("dialog")} { width: min(1180px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); margin: auto; border-radius: var(--_radius); background: var(--_surface); color: var(--_text); overflow: hidden auto; }
${c("dialog")}::backdrop { background: var(--is-backdrop, rgb(0 0 0 / .62)); }
${c("lightbox")} { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: ${s(3.5)}; padding: ${s(4)} ${s(4)} ${s(2)}; }
${c("lightbox-image")} { width: 100%; max-height: calc(100dvh - 180px); object-fit: contain; border-radius: var(--_radius-small); }
${c("lightbox-caption")} { padding: ${s(2)} 0; color: var(--_muted); font-size: var(--_font-small); text-align: center; }

/* Zuschnitt: der Rahmen steht fest, das Bild läuft darunter. Schraffur = fehlende Fläche. */
${c("dialog")}:where(:has(> ${c("crop")})) { width: min(760px, calc(100vw - 24px)); }
${c("crop")} { display: grid; gap: ${s(3.5)}; padding: ${s(4)} ${s(4)} ${s(2)}; }
${c("crop-stage")} {
  position: relative; justify-self: center; width: min(100%, calc(clamp(240px, 52vh, 560px) * var(--_ratio))); aspect-ratio: var(--_ratio);
  border-radius: var(--_radius-small); overflow: hidden; cursor: grab; touch-action: none; user-select: none;
  background: repeating-linear-gradient(45deg, var(--_ground) 0 11px, color-mix(in oklab, var(--_ground) 70%, var(--_text) 8%) 11px 13px);
  outline: 1px solid var(--_border); outline-offset: -1px;
}
${c("crop-stage")}:where(:active) { cursor: grabbing; }
${c("crop-image")} { position: absolute; max-width: none; pointer-events: none; -webkit-user-drag: none; }
${c("crop-added")} {
  position: absolute; bottom: 10px; left: 50%; translate: -50% 0; width: max-content; max-width: calc(100% - 16px);
  padding: ${s(1.5)} ${s(3)}; border-radius: var(--_radius-control); background: var(--_surface); font-size: var(--_font-smaller); font-weight: var(--_control-weight); box-shadow: var(--_shadow);
}
${c("crop-controls")} { display: grid; gap: ${s(3)}; }
${c("crop-formats")} { flex-wrap: wrap; border-radius: min(var(--_radius-control), var(--_radius)); }
:where(${c("crop-formats")}) ${c("format")} { flex: 1 1 auto; min-width: 64px; }
${c("crop-row")} { display: flex; flex-wrap: wrap; align-items: center; gap: ${s(2)} ${s(3.5)}; }
${c("crop-zoom")} { display: flex; flex: 1 1 160px; align-items: center; gap: ${s(2.5)}; font-size: var(--_font-small); color: var(--_muted); }
${c("crop-slider")} { flex: 1; min-width: 80px; accent-color: var(--_accent); }
${c("crop-size")} { margin-inline-start: auto; font-size: var(--_font-small); color: var(--_muted); font-variant-numeric: tabular-nums; }
${c("crop-note")} { color: var(--_warning); font-size: var(--_font-small); }

@container is-root (min-width: 700px) {
  ${c("setup")} { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: ${s(9)}; padding-top: ${s(2)}; }
  ${c("body")} { padding-inline: ${s(8)}; }
  ${c("editor")} { grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); align-items: center; gap: ${s(9)}; }
  ${c("stage")} { justify-self: end; }
}
@container is-root (max-width: 520px) {
  ${c("step-button")} { padding-inline: ${s(1.5)}; gap: ${s(1.5)}; }
  ${c("source-image")} { max-height: 300px; }
  ${c("stage")} { width: min(100%, calc(var(--is-stage-height, clamp(220px, 44vh, 420px)) * var(--_ratio))); }
  ${c("lightbox-photo")} { order: 1; }
  ${c("use-only")} { justify-self: center; margin: 0; }
  :where(${c("refine")}) ${c("suggestions")} { flex-wrap: nowrap; margin-inline: ${s(-5)}; padding-inline: ${s(5)}; overflow-x: auto; scrollbar-width: none; }
  :where(${c("refine")}) ${c("suggestion")} { flex: none; }
  ${c("actions")} { flex-wrap: wrap; padding: ${s(2.5)} ${s(3)}; }
  ${c("actions-hint")} { order: -1; flex: 1 0 100%; padding: 0; text-align: center; }
  ${c("actions-hint")}:where(:empty) { display: none; }
  :where(${c("actions")}) ${c("button-primary")} { flex: 1; }
  ${c("grid")} { grid-template-columns: 1fr 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  ${c("photo")}, ${c("compare")} { transition: none; }
  ${c("waiting")}, ${c("message-badge")} { animation: none; }
  ${c("waiting")}:where(:not(${c("waiting-still")})) { opacity: .6; }
  ${c("spinner")} { animation-duration: 2.4s; }
}
`;
