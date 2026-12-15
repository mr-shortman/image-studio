import { useEffect, useRef, useState, type ButtonHTMLAttributes, type DragEvent, type ReactNode } from "react";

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

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Button({
  tone = "plain",
  busy = false,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "primary" | "plain" | "quiet"; busy?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={`button ${tone} ${props.className ?? ""}`}
      disabled={props.disabled || busy}
      aria-busy={busy || undefined}
    />
  );
}

/** Überschrift eines Schritts. Bekommt beim Wechsel den Fokus, damit Screenreader ihn ankündigen. */
export function Heading({ title, lead }: { title: string; lead?: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else heading.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <header className="heading" aria-live="polite">
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
      {lead && <p>{lead}</p>}
    </header>
  );
}

export function FileButton(props: { onFile: (file: File) => void; tone?: "primary" | "plain" | "quiet"; children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button tone={props.tone} onClick={() => input.current?.click()}>
        {props.children}
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ""; // dieselbe Datei soll erneut wählbar sein
          if (file) props.onFile(file);
        }}
      />
    </>
  );
}

export function useDrop(onFile: (file: File) => void) {
  const [over, setOver] = useState(false);
  return {
    "data-over": over,
    onDragOver: (event: DragEvent) => {
      event.preventDefault();
      setOver(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setOver(false);
      const file = event.dataTransfer.files[0];
      if (file) onFile(file);
    },
  };
}

/** Blendet ein Bild erst ein, wenn es geladen ist. */
export function Photo({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  const [loaded, setLoaded] = useState<string | null>(null);
  return (
    <img
      className={`fade ${className}`}
      src={src}
      alt={alt}
      data-loaded={loaded === src}
      ref={(image) => {
        if (image?.complete && loaded !== src) setLoaded(src);
      }}
      onLoad={() => setLoaded(src)}
    />
  );
}
