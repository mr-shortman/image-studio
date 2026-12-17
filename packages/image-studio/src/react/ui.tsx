import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type DragEvent,
  type ReactNode,
} from "react";
import { useSlot, useStudio, useStudioComponents } from "./context.js";
import { useLeaving } from "./motion.js";
import { join } from "./slots.js";
import type { StudioStep } from "./useImageStudio.js";

const PATHS = {
  photo: "M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Zm8 9a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
  check: "m5 12.5 4.5 4.5L19 7.5",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6 6 18",
  expand: "M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5",
  menu: "M4 7h16M4 12h16M4 17h10",
  chevron: "m9 6 6 6-6 6",
  archive: "M4 5h16v4H4zM5.5 9v10h13V9M10 13h4",
  restore: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  retry: "M19 12a7 7 0 1 1-2.2-5.1M19 4v4h-4",
  crop: "M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2",
} as const;

export type IconProps = { name: keyof typeof PATHS };
export function Icon({ name }: IconProps) {
  const slot = useSlot();
  return (
    <svg {...slot("icon")} viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export type ButtonTone = "primary" | "plain" | "quiet";
export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: ButtonTone;
  /** Die Aktion läuft, der Button ist solange gesperrt. */
  busy?: boolean;
};
export function Button({ tone = "plain", busy = false, className, part, children, ...props }: ButtonProps) {
  const slot = useSlot();
  const own = slot("button", `button-${tone}`);
  return (
    <button
      type="button"
      {...props}
      className={join(own.className, className)}
      part={join(own.part, part)}
      disabled={props.disabled || busy}
      aria-busy={busy || undefined}
    >
      {children}
      {/* Liegt über der Beschriftung, damit der Button seine Breite behält */}
      {busy && <span {...slot("spinner", "button-spinner")} />}
    </button>
  );
}

export type TextFieldProps = {
  /** Für das zugehörige label-Element. */
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** Name für Screenreader, wenn es kein sichtbares label gibt. */
  label?: string;
  placeholder?: string;
  maxLength?: number;
  /** Ab einer Zeile mehrzeilig, ohne Angabe ein einzeiliges Feld, das mit Enter abschickt. */
  rows?: number;
  autoFocus?: boolean;
};
export function TextField({ label, rows, onChange, ...props }: TextFieldProps) {
  const slot = useSlot();
  const common = {
    ...props,
    "aria-label": label,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  };
  return rows === undefined ? (
    <input {...slot("input")} {...common} />
  ) : (
    <textarea {...slot("textarea")} rows={rows} {...common} />
  );
}

export type HeadingProps = { title: string; lead?: string };
/** Überschrift eines Schritts. Bekommt beim Wechsel den Fokus, damit Screenreader ihn ankündigen. */
export function Heading({ title, lead }: HeadingProps) {
  const slot = useSlot();
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else heading.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <div {...slot("heading")} aria-live="polite">
      <h2 {...slot("heading-title")} ref={heading} tabIndex={-1}>
        {title}
      </h2>
      {lead && <p {...slot("heading-lead")}>{lead}</p>}
    </div>
  );
}

export type StepperProps = { steps: StudioStep[]; onStep: (step: StudioStep["step"]) => void };
export function Stepper({ steps, onStep }: StepperProps) {
  const slot = useSlot();
  const { text } = useStudio();
  const { Icon } = useStudioComponents();
  return (
    <nav aria-label={text.progress}>
      <ol {...slot("stepper")}>
        {steps.map(({ step, label, status, reachable }) => (
          <li key={step} {...slot("step", status === "current" && "step-current", status === "done" && "step-done")}>
            <button
              {...slot("step-button")}
              type="button"
              disabled={!reachable}
              aria-current={status === "current" ? "step" : undefined}
              onClick={() => onStep(step)}
            >
              <span {...slot("step-dot")}>{status === "done" ? <Icon name="check" /> : step}</span>
              {label}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export type ActionsProps = {
  error?: string;
  /** Nebeninfo wie Kosten. Ein Fehler hat Vorrang. */
  hint?: string;
  /** Links: meist "Zurück". */
  start?: ReactNode;
  /** Rechts: genau eine Hauptaktion. */
  children?: ReactNode;
};
export function Actions({ error, hint, start, children }: ActionsProps) {
  const slot = useSlot();
  return (
    <div {...slot("actions")}>
      {start}
      <span {...slot("actions-hint")}>
        {error ? (
          <span key={error} {...slot("error")} role="alert">
            {error}
          </span>
        ) : (
          hint
        )}
      </span>
      {children}
    </div>
  );
}

export type DropZoneProps = { onFile: (file: File) => void; error?: string };
export function DropZone({ onFile, error }: DropZoneProps) {
  const slot = useSlot();
  const { text } = useStudio();
  const { Icon } = useStudioComponents();
  const { over, ...handlers } = useDrop(onFile);
  return (
    <div {...slot("dropzone", over && "dropzone-active")} {...handlers}>
      <Icon name="photo" />
      <p {...slot("dropzone-text")}>{text.drop}</p>
      <FileButton tone="primary" onFile={onFile}>
        {text.choosePhoto}
      </FileButton>
      {error && (
        <p {...slot("error")} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function FileButton(props: { onFile: (file: File) => void; tone?: ButtonTone; children: ReactNode }) {
  const { Button } = useStudioComponents();
  const { open, input } = useFileInput(props.onFile);
  return (
    <>
      <Button tone={props.tone} onClick={open}>
        {props.children}
      </Button>
      {input}
    </>
  );
}

/** Öffnet die Dateiauswahl. `input` muss dafür irgendwo gerendert sein. */
export function useFileInput(onFile: (file: File) => void) {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={ref}
      type="file"
      accept="image/jpeg,image/png,image/webp"
      hidden
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = ""; // dieselbe Datei soll erneut wählbar sein
        if (file) onFile(file);
      }}
    />
  );
  return { open: () => ref.current?.click(), input };
}

/** Liegen zwei Ziele ineinander, gilt das innere. Es hat das Ereignis dann schon angenommen. */
export function useDrop(onFile: (file: File) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    onDragOver: (event: DragEvent) => {
      if (event.isDefaultPrevented()) return setOver(false);
      event.preventDefault();
      setOver(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
    },
    onDrop: (event: DragEvent) => {
      setOver(false);
      if (event.isDefaultPrevented()) return;
      event.preventDefault();
      const file = event.dataTransfer.files[0];
      if (file) onFile(file);
    },
  };
}

/**
 * Nimmt ein Bild aus der Zwischenablage an, egal wo auf der Seite der Fokus liegt: Ohne Fokus landet das Ereignis am body
 * und käme im Studio nie an. Eingabefelder behalten ihr eigenes Einfügen, auch die des Hosts.
 */
export function usePaste(onFile: (file: File) => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const paste = (event: ClipboardEvent) => {
      // Im Shadow DOM nennt event.target nur das Studio selbst
      const target = event.composedPath()[0];
      if (event.defaultPrevented) return;
      if (target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea"))) return;
      const file = [...(event.clipboardData?.files ?? [])].find(({ type }) => type.startsWith("image/"));
      if (!file) return;
      event.preventDefault();
      onFile(file);
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  });
}

export type PhotoProps = { src: string; alt: string; className?: string; part?: string };
/** Blendet ein Bild erst ein, wenn es geladen ist. */
export function Photo({ src, alt, className, part }: PhotoProps) {
  const [loaded, setLoaded] = useState<string | null>(null);
  const own = useSlot()("photo", loaded === src && "photo-loaded");
  // Auch ein defektes Bild gilt als geladen, sonst bliebe die Fläche für immer im Ladezustand
  const show = () => setLoaded(src);
  return (
    <img
      className={join(own.className, className)}
      part={join(own.part, part)}
      src={src}
      alt={alt}
      ref={(image) => {
        if (image?.complete && loaded !== src) setLoaded(src);
      }}
      onLoad={show}
      onError={show}
    />
  );
}

export type StatusProps = { children: ReactNode; spinning?: boolean };
/** Arbeitsstand über einem Bild. */
export function Status({ children, spinning = true }: StatusProps) {
  const slot = useSlot();
  return (
    <span {...slot("status")} role="status">
      {spinning && <span {...slot("spinner")} />}
      {/* Neuer Text, neues Element: So blendet jeder Arbeitsschritt ein */}
      <span key={typeof children === "string" ? children : undefined} {...slot("status-text")}>
        {children}
      </span>
    </span>
  );
}

export type SuggestionsProps = { items: string[]; onPick: (item: string) => void; adding?: boolean; disabled?: boolean };
/** Antippbare Ideen. adding: Sie kommen zu einer Liste hinzu, statt sofort etwas auszulösen. */
export function Suggestions({ items, onPick, adding, disabled }: SuggestionsProps) {
  const slot = useSlot();
  if (items.length === 0) return null;
  return (
    <div {...slot("suggestions")}>
      {items.map((item) => (
        <button key={item} {...slot("suggestion")} type="button" disabled={disabled} onClick={() => onPick(item)}>
          {adding && "+ "}
          {item}
        </button>
      ))}
    </div>
  );
}

export type DialogProps = { label: string; onClose: () => void; children: ReactNode };
/** Ist offen, solange er gerendert wird. Innerhalb von <Presence> blendet er danach aus. */
export function Dialog({ label, onClose, children }: DialogProps) {
  const slot = useSlot();
  const dialog = useRef<HTMLDialogElement>(null);
  const leaving = useLeaving();
  useLayoutEffect(() => {
    if (leaving) return;
    const element = dialog.current!;
    element.showModal();
    // Escape schließt nur diesen Dialog, nicht zugleich einen des Hosts, in dem das Studio liegt
    const keepEscape = (event: KeyboardEvent) => event.key === "Escape" && event.stopPropagation();
    window.addEventListener("keydown", keepEscape, true);
    return () => {
      window.removeEventListener("keydown", keepEscape, true);
      element.close(); // gibt den Fokus an den auslösenden Button zurück
    };
  }, [leaving]);
  return (
    <dialog
      {...slot("dialog")}
      ref={dialog}
      aria-label={label}
      // Im Strict Mode schließt und öffnet der Effekt einmal, das verspätete close-Ereignis zählt dann nicht
      onClose={(event) => !event.currentTarget.open && onClose()}
      onClick={(event) => event.target === dialog.current && onClose()}
    >
      {children}
    </dialog>
  );
}
