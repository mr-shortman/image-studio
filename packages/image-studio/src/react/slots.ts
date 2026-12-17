/**
 * Namen aller Elemente, die der Host gestalten kann: als Schlüssel in `classNames`, als `::part(name)` im CSS der App
 * und als Klasse `.is-name` in der Prop `css`. Zustände wie "look-selected" kommen zum Namen des Elements hinzu.
 */
export const SLOTS = [
  "root", "body", "heading", "heading-title", "heading-lead", "icon", "error", "spinner", "status", "status-text",
  "view", "skeleton", "skeleton-item", "skeleton-steps", "skeleton-title", "skeleton-block", "skeleton-runs", "skeleton-run",
  "frame", "pane", "runs-bar", "runs-count", "sidebar", "drawer",
  "runs", "run-new", "run-list", "run-footer", "run-note", "run-more",
  "run-section", "run-section-title", "run-section-current", "run-section-icon", "run-section-count", "run-section-body",
  "run-items", "run", "run-current", "run-open", "run-thumb", "run-image", "run-text", "run-title",
  "run-status", "run-status-failed", "run-status-fresh", "run-dot", "run-archive",

  "button", "button-primary", "button-plain", "button-quiet", "button-spinner",
  "stepper", "step", "step-current", "step-done", "step-button", "step-dot",
  "message", "message-text", "message-badge", "message-actions",
  "actions", "actions-hint",
  "photo", "photo-loaded", "waiting", "waiting-still", "working", "revealed",
  "input", "textarea", "field", "field-label", "field-hint",

  "dropzone", "dropzone-active", "dropzone-text", "without-photo",
  "setup", "source", "source-active", "source-image", "source-caption", "source-progress", "source-progress-bar", "source-percent", "describe", "choices",
  "looks", "look", "look-selected", "look-frame", "look-image",
  "look-own", "look-empty", "look-empty-active", "look-progress", "look-progress-bar", "look-note",
  "formats", "format", "format-selected", "format-thumb", "format-shape",

  "editor", "stage", "stage-checking", "stage-image", "stage-image-contained", "compare", "compare-idle", "compare-image", "compare-label",
  "side-frame", "side", "side-idle", "side-hidden", "wait", "wait-wish", "wait-wish-label", "wait-tip", "wait-next", "notice", "notice-text", "notice-label",
  "refine", "refine-label", "refine-row", "suggestions", "suggestion", "suggestion-pending",
  "versions", "versions-label", "versions-list", "version", "version-selected", "version-image", "use-only",

  "grid", "grid-item", "tile", "tile-selected", "tile-planned", "tile-idea", "tile-idea-line", "tile-pending", "tile-checking", "tile-add", "tile-frame", "tile-image",
  "tile-tick", "tile-corners", "tile-corner", "tile-label", "tile-warning", "tile-fix", "tile-error", "tile-retry",
  "crop", "crop-stage", "crop-image", "crop-image-gliding", "crop-added", "crop-controls", "crop-formats", "crop-row", "crop-zoom", "crop-slider",
  "crop-size", "crop-note",
  "dialog", "lightbox", "lightbox-item", "lightbox-photo", "lightbox-image", "lightbox-caption",
] as const;
export type StudioSlot = (typeof SLOTS)[number];
export type StudioClassNames = Partial<Record<StudioSlot, string>>;

export const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" ");

export type SlotFunction = (...names: (StudioSlot | "" | false | undefined)[]) => { className: string; part: string };

export const createSlot =
  (classNames: StudioClassNames = {}): SlotFunction =>
  (...names) => {
    const used = names.filter((name): name is StudioSlot => Boolean(name));
    return {
      className: join("is-base", ...used.map((name) => join(`is-${name}`, classNames[name]))),
      part: used.join(" "),
    };
  };
