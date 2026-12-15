/** Seitenleiste. Ob sie neben dem Wizard Platz hat, entscheidet die Breite des Studios, nicht die des Fensters. */
export const sidebarCss = /* css */ `
.shell { container-type: inline-size; }
.layout { display: grid; border: 1px solid var(--border); border-radius: calc(var(--radius) * 1.4); background: var(--surface); overflow: clip; }
.pane { display: flex; flex-direction: column; min-width: 0; }
.pane > .studio { flex: 1; border: 0; border-radius: 0; background: none; overflow: visible; }
.layout > .sidebar { display: none; }
.runs-bar { padding: 10px 12px 0; }
.runs-bar small { min-width: 22px; padding: 1px 6px; border-radius: 999px; background: var(--ground); text-align: center; }

.sidebar { display: flex; flex-direction: column; font-size: 14px; overflow: hidden; }
.new-run { flex: none; margin: 12px; }
.run-list { flex: 1; min-height: 0; padding: 0 12px 12px; overflow-y: auto; }
.run-footer { flex: none; padding: 6px 12px; border-top: 1px solid var(--border); }
.runs { display: grid; gap: 2px; }
.run { position: relative; display: flex; align-items: center; border-radius: var(--radius-small); }
.run:hover { background: color-mix(in oklab, var(--text) 5%, transparent); }
.run[data-current="true"] { background: color-mix(in oklab, var(--text) 9%, transparent); }
.run-open { flex: 1; display: flex; align-items: center; gap: 10px; min-width: 0; padding: 7px; border: 0; border-radius: inherit; background: none; text-align: start; }
.thumb { position: relative; display: grid; place-items: center; width: 44px; height: 44px; flex: none; border-radius: 9px; overflow: hidden; background: color-mix(in oklab, var(--text) 7%, transparent); color: var(--muted); }
.thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.run-text { display: grid; min-width: 0; }
.run-text > span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; line-height: 1.3; }
.run[data-current="true"] .run-text > span { font-weight: 600; }
.run-text [data-status="failed"] { color: var(--danger); }
.run-text small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.run-text [data-status="fresh"] { color: var(--text); font-weight: 600; }
.run-text i { display: inline-block; width: 8px; height: 8px; margin-inline-end: 6px; border-radius: 50%; background: var(--accent); }
.run-archive { display: grid; place-items: center; width: 40px; height: 44px; flex: none; padding: 0; border: 0; border-radius: var(--radius-small); background: none; color: var(--muted); }
.run-archive:hover { color: var(--text); }
.run-archive .icon { width: 18px; height: 18px; }
.section summary { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 4px 8px; border-radius: var(--radius-small); color: var(--muted); font-weight: 600; cursor: pointer; list-style: none; }
.section summary::-webkit-details-marker { display: none; }
.section summary:hover, .section:not([open]) summary[data-current="true"] { color: var(--text); }
.section:not([open]) summary[data-current="true"] { background: color-mix(in oklab, var(--text) 9%, transparent); }
.section summary > .icon { width: 16px; height: 16px; transition: rotate .15s; }
.section[open] summary > .icon { rotate: 90deg; }
.section summary .spinner { width: 13px; height: 13px; margin-inline-start: auto; }
.section-body { max-height: min(260px, 36dvh); padding-bottom: 6px; overflow-y: auto; }
.more { width: 100%; }
.note { padding: 6px 8px; color: var(--muted); font-size: 13px; text-wrap: pretty; }
.run-footer > .note:empty { display: none; }

dialog.drawer { width: min(320px, calc(100vw - 48px)); height: 100dvh; max-height: none; margin: 0; border-radius: 0; }
.drawer-close { margin: 8px 8px 0; }
.drawer .sidebar { height: calc(100dvh - 50px); }

@container (min-width: 900px) {
  .layout:has(> .sidebar) { grid-template-columns: 284px minmax(0, 1fr); }
  /* contain: Eine lange Liste scrollt, statt das ganze Studio in die Länge zu ziehen */
  .layout > .sidebar { position: sticky; top: 0; display: flex; align-self: start; height: 100%; max-height: 100dvh; contain: size; }
  .layout:has(> .sidebar) { background: linear-gradient(to right, var(--ground) 283px, var(--border) 283px 284px, var(--surface) 284px); }
  .runs-bar { display: none; }
}
@media (prefers-reduced-motion: reduce) { .section summary > .icon { transition: none; } }
`;
