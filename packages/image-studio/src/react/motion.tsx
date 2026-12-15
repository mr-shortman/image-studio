import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

/** Nach dieser Zeit geht es auch ohne das Bild weiter, dann lädt es sichtbar nach. */
const PRELOAD_LIMIT_MS = 8000;
/** Etwas länger als der Übergang in styles.ts. */
const LEAVE_MS = 220;

export const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------------------------ Bilder vorladen

const preloading = new Map<string, Promise<void>>();
const preloaded = new Set<string>();

/** Lädt und dekodiert ein Bild, bevor es gezeigt wird. Schlägt nie fehl: Ein defektes Bild darf nichts aufhalten. */
export function preload(src: string): Promise<void> {
  const known = preloading.get(src);
  if (known) return known;
  const image = new Image();
  const loaded = new Promise<boolean>((done) => {
    image.onload = () => done(true);
    image.onerror = () => done(false);
    setTimeout(() => done(false), PRELOAD_LIMIT_MS);
  });
  image.src = src;
  const task = loaded.then(async (ok) => {
    if (ok) {
      await image.decode?.().catch(() => {});
      preloaded.add(src);
    } else preloading.delete(src); // beim nächsten Mal neu versuchen
  });
  preloading.set(src, task);
  return task;
}

/**
 * Hält den bisherigen Stand fest, bis das Bild des neuen geladen ist. So löst ein Bild das andere ab,
 * ohne dass dazwischen eine leere Fläche steht. Ohne `src` gilt der neue Stand sofort.
 */
export function useSettled<T>(target: T, src: string | undefined): T {
  const [ready, setReady] = useState(src);
  const last = useRef(target);
  const settled = src === undefined || src === ready || preloaded.has(src);
  useEffect(() => {
    if (settled) last.current = target;
  });
  useEffect(() => {
    if (src === undefined) return;
    let active = true;
    void preload(src).then(() => active && setReady(src));
    return () => {
      active = false;
    };
  }, [src]);
  return settled ? target : last.current;
}

// ----------------------------------------------------------------- Bewegung

/** Rücken Kinder an eine andere Stelle, gleiten sie dorthin, statt zu springen. */
export function useGlide(container: RefObject<HTMLElement | null>) {
  const before = useRef({ width: 0, places: new Map<Element, { x: number; y: number }>() });
  useLayoutEffect(() => {
    const parent = container.current;
    if (!parent) return;
    const { width, places } = before.current;
    const next = new Map<Element, { x: number; y: number }>();
    // Nach einer Größenänderung hat sich alles verschoben, ohne dass der Nutzer etwas getan hat
    const still = width !== parent.offsetWidth || prefersReducedMotion();
    for (const child of parent.children as Iterable<Element> & HTMLCollectionOf<HTMLElement>) {
      // offset statt getBoundingClientRect: Scrollen und laufende Animationen zählen nicht mit
      // Wovon offset ausgeht, wechselt mit den Animationen darüber. Es zählt nur die Lage im Container
      const inside = child.offsetParent === parent;
      const place = {
        x: child.offsetLeft - (inside ? 0 : parent.offsetLeft),
        y: child.offsetTop - (inside ? 0 : parent.offsetTop),
      };
      next.set(child, place);
      const old = places.get(child);
      if (still || !old || (old.x === place.x && old.y === place.y)) continue;
      child.animate?.([{ translate: `${old.x - place.x}px ${old.y - place.y}px` }, { translate: "0 0" }], {
        duration: 320,
        easing: "cubic-bezier(.2, .7, .2, 1)",
      });
    }
    before.current = { width: parent.offsetWidth, places: next };
  });
}

// ------------------------------------------------------------------ Ausblenden

const LeavingContext = createContext(false);
/** true, während ein Dialog noch ausblendet. */
export const useLeaving = () => useContext(LeavingContext);

/** Ohne `overlay` verschwindet ein geschlossener Dialog sofort, dann lohnt sich das Warten nicht. */
const canLeave = () =>
  typeof CSS !== "undefined" && CSS.supports?.("overlay", "auto") === true && !prefersReducedMotion();

/** Lässt einen Dialog nach dem Schließen noch so lange stehen, bis er ausgeblendet ist. */
export function Presence({ children }: { children: ReactNode }) {
  const present = Boolean(children);
  const kept = useRef<ReactNode>(null);
  const [gone, setGone] = useState(true);
  useLayoutEffect(() => {
    if (!present) return;
    kept.current = children;
  });
  useLayoutEffect(() => {
    if (present) return setGone(false);
    const timer = setTimeout(() => setGone(true), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [present]);
  const leaving = !present && !gone && canLeave();
  return (
    <LeavingContext.Provider value={leaving}>{present ? children : leaving ? kept.current : null}</LeavingContext.Provider>
  );
}
