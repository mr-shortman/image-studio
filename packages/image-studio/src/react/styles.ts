/** Liegt im Shadow Root. Der Host steuert das Aussehen nur über die --is-Variablen. */
export const css = /* css */ `
:host {
  --text: var(--is-text, light-dark(#1b1b19, #f1f1ee));
  --muted: var(--is-muted, light-dark(#6a6a64, #a5a59e));
  --surface: var(--is-surface, light-dark(#ffffff, #191918));
  --ground: var(--is-ground, light-dark(#f5f5f3, #232321));
  --border: var(--is-border, light-dark(#e2e2de, #373734));
  --accent: var(--is-accent, light-dark(#1b1b19, #f1f1ee));
  --on-accent: var(--is-on-accent, light-dark(#ffffff, #1b1b19));
  --danger: var(--is-danger, light-dark(#b3261e, #ff9a92));
  --warning: light-dark(#7d4e00, #f0c274);
  --warning-ground: light-dark(#fdf3e0, #33290f);
  --radius: var(--is-radius, 14px);
  --radius-small: calc(var(--radius) * .7);
  --ease: cubic-bezier(.2, .7, .2, 1);
  color: var(--text);
  font-family: var(--is-font, inherit);
  font-size: 15px;
  line-height: 1.45;
  text-align: start;
}
*, *::before, *::after { box-sizing: border-box; }
h2, p, ul, ol, fieldset, legend, figure { margin: 0; padding: 0; border: 0; min-width: 0; }
ul, ol { list-style: none; }
img { display: block; max-width: 100%; }
button, input, textarea { font: inherit; color: inherit; }
button { cursor: pointer; touch-action: manipulation; }
button:disabled { cursor: not-allowed; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
h2:focus { outline: none; }
small { font-size: 13px; font-weight: 400; color: var(--muted); }
.error { color: var(--danger); }
.row { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.icon { width: 20px; height: 20px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }

.studio {
  container-type: inline-size; display: flex; flex-direction: column; min-height: 640px;
  border: 1px solid var(--border); border-radius: calc(var(--radius) * 1.4); background: var(--surface); overflow: clip;
}
.center { align-items: center; justify-content: center; gap: 20px; padding: 32px 20px; text-align: center; }
.badge { display: grid; place-items: center; width: 56px; height: 56px; border-radius: 50%; background: var(--accent); color: var(--on-accent); animation: pop .4s var(--ease); }
.badge .icon { width: 28px; height: 28px; }
.center .heading { margin: 0; }

.button {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 42px; padding: 8px 18px;
  border: 1px solid var(--border); border-radius: 999px; background: var(--surface); font-weight: 550; white-space: nowrap;
  transition: background-color .15s, border-color .15s, opacity .15s;
}
.button:hover:not(:disabled) { background: var(--ground); }
.button.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.button.primary:hover:not(:disabled) { background: color-mix(in oklab, var(--accent) 86%, var(--surface)); }
.button.quiet { border-color: transparent; background: none; color: var(--muted); }
.button.quiet:hover:not(:disabled) { color: var(--text); background: var(--ground); }
.button:disabled { opacity: .4; }
.button[aria-busy] { opacity: .7; cursor: progress; }

.stepper { display: flex; justify-content: center; gap: 4px; padding: 16px 12px 0; }
.stepper li { display: flex; align-items: center; }
.stepper li + li::before { content: ""; width: clamp(10px, 4cqi, 40px); height: 1px; background: var(--border); }
.stepper button { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 4px 10px; border: 0; border-radius: 999px; background: none; color: var(--muted); font-size: 14px; }
.stepper button:disabled { opacity: .65; }
.stepper button:hover:not(:disabled) { color: var(--text); }
.stepper .dot { display: grid; place-items: center; width: 24px; height: 24px; border: 1px solid var(--border); border-radius: 50%; font-size: 13px; font-variant-numeric: tabular-nums; }
.stepper .icon { width: 14px; height: 14px; stroke-width: 2.6; }
.stepper [data-state="current"] button { color: var(--text); font-weight: 600; }
.stepper [data-state="current"] .dot { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.stepper [data-state="done"] .dot { border-color: var(--text); color: var(--text); }

.body { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 20px; width: 100%; padding: 24px 20px 28px; }
.heading { text-align: center; }
.heading h2 { font-size: clamp(21px, 3.4cqi, 28px); font-weight: 600; line-height: 1.2; letter-spacing: -.015em; text-wrap: balance; }
.heading p { margin-top: 6px; color: var(--muted); text-wrap: balance; }

.drop {
  flex: 1; display: grid; place-content: center; justify-items: center; gap: 14px; width: 100%; max-width: 760px; min-height: 320px; padding: 24px;
  border: 1.5px dashed var(--border); border-radius: var(--radius); background: var(--ground); text-align: center; transition: border-color .15s;
}
.drop:hover, .drop[data-over="true"], .setup[data-over="true"] .source { border-color: var(--accent); }
.drop > .icon { width: 36px; height: 36px; stroke-width: 1.4; color: var(--muted); }
.below { margin-top: -8px; }

.setup { display: grid; gap: 24px; width: 100%; max-width: 860px; }
.source { position: relative; align-self: start; border: 1.5px solid transparent; border-radius: var(--radius); overflow: hidden; background: var(--ground); }
.source img { width: 100%; max-height: 440px; object-fit: cover; }
.source figcaption { position: absolute; inset: auto 0 12px; display: flex; justify-content: center; }
.describe { display: grid; align-content: start; justify-items: start; gap: 8px; }
.choices { display: grid; align-content: start; gap: 22px; }
legend, .field > span { font-size: 14px; font-weight: 600; }
legend + * , .field > span + * { margin-top: 10px; }
.field { display: grid; }
textarea, .prompt input {
  width: 100%; padding: 11px 14px; border: 1px solid var(--border); border-radius: var(--radius-small); background: var(--surface); resize: none;
}
textarea:focus-visible, .prompt:focus-within { outline: 2px solid var(--accent); outline-offset: -1px; }
::placeholder { color: var(--muted); opacity: 1; }
.looks { display: grid; grid-template-columns: repeat(auto-fit, minmax(84px, 1fr)); gap: 10px; }
.look { display: grid; gap: 6px; padding: 0; border: 0; background: none; font-size: 14px; text-align: center; color: var(--muted); }
.look img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: var(--radius-small); outline: 1px solid var(--border); outline-offset: -1px; transition: outline-color .15s; }
.look:hover { color: var(--text); }
.look[aria-pressed="true"] { color: var(--text); font-weight: 600; }
.look[aria-pressed="true"] img { outline: 2.5px solid var(--accent); outline-offset: 2px; }
.segments { display: flex; gap: 4px; padding: 4px; border-radius: 999px; background: var(--ground); }
.segments button { flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; padding: 4px; border: 0; border-radius: 999px; background: none; font-size: 14px; color: var(--muted); }
.segments button[aria-pressed="true"] { background: var(--surface); color: var(--text); font-weight: 600; box-shadow: 0 1px 3px rgb(0 0 0 / .14); }
.segments i { border: 1.5px solid currentColor; border-radius: 2px; }

.stage {
  position: relative; width: min(100%, 720px, calc(clamp(260px, 56vh, 640px) * var(--ratio))); aspect-ratio: var(--ratio);
  border-radius: var(--radius); overflow: hidden; background: var(--ground);
}
.stage > img { width: 100%; height: 100%; object-fit: cover; }
.stage > img.contain { object-fit: contain; }
.fade { opacity: 0; transition: opacity .45s var(--ease); }
.fade[data-loaded="true"] { opacity: 1; }
.waiting { animation: breathe 2.2s ease-in-out infinite alternate; }
.waiting.still { animation: none; opacity: .35; }
@keyframes breathe { from { opacity: .9; } to { opacity: .5; } }
@keyframes pop { from { scale: .6; opacity: 0; } }
@keyframes spin { to { rotate: 360deg; } }
.pill {
  display: inline-flex; align-items: center; gap: 9px; padding: 9px 16px; border-radius: 999px; background: var(--surface); font-size: 14px; font-weight: 550;
  box-shadow: 0 2px 12px rgb(0 0 0 / .16);
}
.stage .pill, .frame .pill { position: absolute; top: 50%; left: 50%; translate: -50% -50%; width: max-content; max-width: calc(100% - 16px); text-align: start; line-height: 1.25; }
.spinner { width: 16px; height: 16px; flex: none; border: 2px solid var(--border); border-top-color: var(--accent); border-radius: 50%; animation: spin .9s linear infinite; }
.inset {
  position: absolute; left: 12px; bottom: 12px; display: grid; width: clamp(72px, 20%, 108px); padding: 3px; border: 0; border-radius: var(--radius-small);
  background: var(--surface); box-shadow: 0 2px 12px rgb(0 0 0 / .22); font-size: 12px; text-align: center; transition: scale .2s var(--ease);
}
.inset:hover { scale: 1.04; }
.inset img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: calc(var(--radius-small) - 3px); }
.inset span { padding: 4px 2px 2px; }

.editor { display: grid; justify-items: center; gap: 20px; width: 100%; max-width: 980px; }
.side { display: grid; align-content: center; gap: 22px; width: 100%; max-width: 560px; transition: opacity .3s; }
.side[data-idle="true"] { opacity: .35; }
.notice { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; width: 100%; padding: 12px 16px; border-radius: var(--radius-small); background: var(--warning-ground); color: var(--warning); font-size: 14px; }
.notice .button { color: var(--text); }
.versions { display: grid; gap: 8px; }
.versions > span, .composer label { font-size: 14px; font-weight: 600; }
.versions > div { display: flex; gap: 8px; padding: 3px; overflow-x: auto; }
.only { justify-self: start; margin-inline-start: -18px; }
.versions button { flex: none; width: 52px; padding: 0; border: 0; border-radius: 10px; background: none; }
.versions img { width: 52px; height: 52px; object-fit: cover; border-radius: 10px; opacity: .6; }
.versions button[aria-pressed="true"] { outline: 2px solid var(--accent); outline-offset: 1px; }
.versions button:is([aria-pressed="true"], :hover) img { opacity: 1; }

.composer { display: grid; gap: 12px; }
.composer .chips { justify-content: flex-start; }
.prompt { display: flex; gap: 6px; padding: 5px; border: 1px solid var(--border); border-radius: 999px; }
.prompt input { flex: 1; min-width: 0; padding: 6px 14px; border: 0; background: none; outline: none; }
.prompt .button { border-color: transparent; background: var(--ground); }
.chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.chips button { min-height: 34px; padding: 5px 14px; border: 1px solid var(--border); border-radius: 999px; background: none; font-size: 14px; color: var(--muted); transition: color .15s, border-color .15s; }
.chips button:hover:not(:disabled) { color: var(--text); border-color: var(--muted); }
.chips button:disabled { opacity: .5; }

.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, max(150px, 21cqi)), 1fr)); gap: 18px 14px; width: 100%; max-width: 1080px; }
.tile { position: relative; display: grid; align-content: start; gap: 8px; width: 100%; padding: 0; border: 0; background: none; font-size: 14px; text-align: start; }
.tile > p { color: var(--muted); overflow-wrap: anywhere; }
.tile > .warning { color: var(--warning); font-size: 13px; }
.tile > .error { color: var(--danger); font-size: 13px; }
.frame { position: relative; display: grid; place-items: center; width: 100%; aspect-ratio: var(--ratio); padding: 0; border: 0; border-radius: var(--radius); overflow: hidden; background: var(--ground); }
.frame > img { grid-area: 1 / 1; width: 100%; height: 100%; object-fit: cover; }
.frame > .button { grid-area: 1 / 1; z-index: 1; }
button.frame[aria-pressed="true"] { outline: 3px solid var(--accent); outline-offset: 2px; }
.tick { position: absolute; top: 10px; left: 10px; display: grid; place-items: center; width: 26px; height: 26px; border: 2px solid #fff; border-radius: 50%; background: rgb(0 0 0 / .25); box-shadow: 0 0 0 1px rgb(0 0 0 / .12); }
[aria-pressed="true"] > .tick { background: var(--accent); color: var(--on-accent); }
.tick .icon { width: 15px; height: 15px; stroke-width: 3; }
.corners { position: absolute; top: 6px; right: 6px; display: grid; gap: 6px; }
.corner { position: absolute; top: 6px; right: 6px; display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%; background: var(--surface); box-shadow: 0 1px 6px rgb(0 0 0 / .16); }
.corners .corner { position: static; }
.corner .icon { width: 17px; height: 17px; }
.planned .frame, .add .frame { border: 1.5px dashed var(--border); background: none; }
.planned .frame:focus-within { border: 1.5px solid var(--accent); }
.planned .frame { cursor: text; }
.planned textarea { width: 100%; max-height: 100%; padding: 12px 18px; border: 0; background: none; outline: none; font-size: 15px; text-align: center; field-sizing: content; }
.planned .corner { background: none; box-shadow: none; color: var(--muted); }
.planned .corner:hover { color: var(--text); }
.add .frame { gap: 6px; align-content: center; color: var(--muted); transition: color .15s, border-color .15s; }
.add:hover:not(:disabled) .frame { color: var(--text); border-color: var(--muted); }
.add:disabled { opacity: .4; }

.actions { position: sticky; bottom: 0; z-index: 2; display: flex; align-items: center; gap: 8px; width: 100%; padding: 12px 20px; border-top: 1px solid var(--border); background: var(--surface); }
.spacer { flex: 1; min-width: 0; padding-inline: 8px; color: var(--muted); font-size: 14px; text-align: end; }

dialog { width: min(1180px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); padding: 0; border: 0; border-radius: var(--radius); background: var(--surface); color: var(--text); overflow: hidden auto; }
dialog::backdrop { background: rgb(0 0 0 / .62); }
.lightbox { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 14px; padding: 16px 16px 8px; }
.lightbox img { width: 100%; max-height: calc(100dvh - 180px); object-fit: contain; border-radius: var(--radius-small); }
.lightbox figcaption { padding: 8px 0; color: var(--muted); font-size: 14px; text-align: center; }

/* Zuschnitt: der Rahmen steht fest, das Bild läuft darunter. Schraffur = fehlende Fläche. */
.crop { display: grid; gap: 14px; width: min(720px, calc(100vw - 24px)); padding: 16px 16px 8px; }
dialog:has(> .crop) { width: min(760px, calc(100vw - 24px)); }
.crop-stage {
  position: relative; justify-self: center; width: min(100%, calc(clamp(240px, 52vh, 560px) * var(--ratio))); aspect-ratio: var(--ratio);
  border-radius: var(--radius-small); overflow: hidden; cursor: grab; touch-action: none; user-select: none;
  background: repeating-linear-gradient(45deg, var(--ground) 0 11px, color-mix(in oklab, var(--ground) 70%, var(--text) 8%) 11px 13px);
  outline: 1px solid var(--border); outline-offset: -1px;
}
.crop-stage:active { cursor: grabbing; }
.crop-stage > img { position: absolute; max-width: none; pointer-events: none; -webkit-user-drag: none; }
.crop-added {
  position: absolute; bottom: 10px; left: 50%; translate: -50% 0; width: max-content; max-width: calc(100% - 16px);
  padding: 6px 12px; border-radius: 999px; background: var(--surface); font-size: 13px; font-weight: 550; box-shadow: 0 2px 10px rgb(0 0 0 / .18);
}
.crop-controls { display: grid; gap: 12px; }
.crop-ratios { flex-wrap: wrap; border-radius: var(--radius); }
.crop-ratios button { flex: 1 1 auto; min-width: 64px; }
.crop-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
.crop-zoom { display: flex; flex: 1 1 160px; align-items: center; gap: 10px; font-size: 14px; color: var(--muted); }
.crop-zoom input { flex: 1; min-width: 80px; accent-color: var(--accent); }
.crop-size { margin-inline-start: auto; font-size: 14px; color: var(--muted); font-variant-numeric: tabular-nums; }
.crop-note { color: var(--warning); font-size: 14px; }

@container (min-width: 700px) {
  .setup { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 36px; padding-top: 8px; }
  .body { padding-inline: 32px; }
  .editor { grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); align-items: center; gap: 36px; }
  .stage { justify-self: end; }
}
@container (max-width: 520px) {
  .stepper button { padding-inline: 6px; gap: 6px; }
  .source img { max-height: 300px; }
  .stage { width: min(100%, calc(clamp(220px, 44vh, 420px) * var(--ratio))); }
  .lightbox figure:last-child { order: -1; }
  .only { justify-self: center; margin: 0; }
  .composer .chips { flex-wrap: nowrap; margin-inline: -20px; padding-inline: 20px; overflow-x: auto; scrollbar-width: none; }
  .composer .chips button { flex: none; }
  .actions { flex-wrap: wrap; padding: 10px 12px; }
  .actions .spacer { order: -1; flex: 1 0 100%; padding: 0; text-align: center; }
  .actions .spacer:empty { display: none; }
  .actions .primary { flex: 1; }
  .grid { grid-template-columns: 1fr 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  .fade, .inset { transition: none; }
  .waiting, .badge { animation: none; }
  .waiting { opacity: .6; }
  .spinner { animation-duration: 2.4s; }
}
`;
