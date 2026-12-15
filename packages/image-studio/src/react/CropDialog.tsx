import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { CROP_RATIOS, ratioOf, type CropFrame, type CropRatio, type StudioResult } from "../contract/index.js";
import { useSlot, useStudio, useStudioComponents } from "./context.js";

/**
 * Zuschnitt-Dialog. Der Rahmen steht fest, das Bild wird darunter verschoben und gezoomt.
 * Die Rahmenberechnung ist in reinen Funktionen oben gepaart und ohne DOM testbar.
 *
 * View: { s, ox, oy } — s ist die Bildbreite in Anteilen der Dialogbreite, ox/oy die Bildlage
 * in Anteilen der Dialogbreite bzw. -höhe. Der Ausschnitt folgt daraus immer im Zielseitenverhältnis.
 */
export type View = { s: number; ox: number; oy: number };

/** Unter dieser langen Kante endet der Zoom; der Server lehnt kleinere Ausgaben ebenfalls ab. */
const MIN_OUTPUT_EDGE = 512;
/** Untere Zoomgrenze, damit das Bild nicht verschwindet. */
const MIN_ZOOM = 0.1;
/** Untere Grenze des Zoomreglers. */
const SLIDER_MIN = 0.25;
/** Ragt der Rahmen weniger als 1 % über das Bild hinaus, rastet er am Rand ein. */
const SNAP = 0.01;
/** Mindestanteil des Originals im Ausschnitt, wie ihn der Server prüft. */
const MIN_ORIGINAL_SHARE = 0.3;

/** Größter Ausschnitt ohne Ergänzung, zentriert. Startzustand nach jedem Formatwechsel. */
export function fillFrame(srcW: number, srcH: number, ratio: CropRatio): CropFrame {
  const r = ratioOf(ratio);
  const width = Math.min(srcW, srcH * r);
  const height = width / r;
  return { x: (srcW - width) / 2 / srcW, y: (srcH - height) / 2 / srcH, width: width / srcW, height: height / srcH };
}

/** Das ganze Bild im neuen Format, zentriert; die fehlenden Ränder ragen über das Bild hinaus. */
export function wholeFrame(srcW: number, srcH: number, ratio: CropRatio): CropFrame {
  const r = ratioOf(ratio);
  const width = Math.max(srcW, srcH * r);
  const height = width / r;
  return { x: (srcW - width) / 2 / srcW, y: (srcH - height) / 2 / srcH, width: width / srcW, height: height / srcH };
}

export function outputSize(frame: CropFrame, srcW: number, srcH: number): { width: number; height: number } {
  return { width: Math.round(frame.width * srcW), height: Math.round(frame.height * srcH) };
}

/** true, sobald eine Fläche fehlt, die das Modell ergänzen muss. */
export function needsExtension(frame: CropFrame): boolean {
  const e = 1e-6;
  return frame.x < -e || frame.y < -e || frame.x + frame.width > 1 + e || frame.y + frame.height > 1 + e;
}

/** Anteil des Ausschnitts, der im Bild liegt. Unter 30 % lehnt der Server ab. */
export function originalShare(frame: CropFrame): number {
  const overlapW = Math.min(1, frame.x + frame.width) - Math.max(0, frame.x);
  const overlapH = Math.min(1, frame.y + frame.height) - Math.max(0, frame.y);
  if (overlapW <= 0 || overlapH <= 0) return 0;
  return (overlapW * overlapH) / (frame.width * frame.height);
}

/** Das Format des Bildes, am nächstliegendsten aus CROP_RATIOS. */
export function nearestRatio(srcW: number, srcH: number): CropRatio {
  const r = srcW / srcH;
  return CROP_RATIOS.reduce((best, candidate) =>
    Math.abs(ratioOf(candidate) - r) < Math.abs(ratioOf(best) - r) ? candidate : best,
  );
}

/**
 * Kanten, die weniger als 1 % über das Bild hinausragen, rasten ein. Das Verhältnis bleibt: Passt der
 * Rahmen ins Bild, wird er nur verschoben. Ist er auf einer Achse haarscharf zu groß, schrumpft er auf
 * die volle Bildkante und die andere Achse zentriert mit.
 */
export function snapFrame(frame: CropFrame): CropFrame {
  let { x, y, width, height } = frame;

  /** Lage einer Achse nach dem Einrasten (0 bis 1 ist das Bild) und der Faktor für beide Achsen. */
  const snapAxis = (start: number, size: number): { start: number; scale: number } => {
    const before = -start;
    const after = start + size - 1;
    if (before <= 0 && after <= 0) return { start, scale: 1 };
    if (before < SNAP && after < SNAP) {
      if (size > 1) return { start: 0, scale: 1 / size };
      return { start: before > 0 ? 0 : 1 - size, scale: 1 };
    }
    // Die andere Seite ragt weit hinaus und wird ohnehin ergänzt: nur die haarscharfe Seite bündig legen
    if (before > 0 && before < SNAP) return { start: 0, scale: 1 };
    if (after > 0 && after < SNAP) return { start: 1 - size, scale: 1 };
    return { start, scale: 1 };
  };

  const horizontal = snapAxis(x, width);
  x = horizontal.start;
  y += (height * (1 - horizontal.scale)) / 2;
  width *= horizontal.scale;
  height *= horizontal.scale;

  const vertical = snapAxis(y, height);
  y = vertical.start;
  x += (width * (1 - vertical.scale)) / 2;
  width *= vertical.scale;
  height *= vertical.scale;

  return { x, y, width, height };
}

export function viewToFrame(view: View, srcW: number, srcH: number, ratio: CropRatio): CropFrame {
  const r = ratioOf(ratio);
  return {
    x: -view.ox / view.s,
    y: (-view.oy * srcW) / (r * view.s * srcH),
    width: 1 / view.s,
    height: srcW / (r * view.s * srcH),
  };
}

export function frameToView(frame: CropFrame, srcW: number, srcH: number, ratio: CropRatio): View {
  const s = 1 / frame.width;
  return { s, ox: -frame.x * s, oy: (-frame.y * s * srcH * ratioOf(ratio)) / srcW };
}

/** Höchster Zoom, bei dem die Ausgabe noch mindestens 512 px an der langen Kante hat. */
export function maxZoom(srcW: number, ratio: CropRatio): number {
  const r = ratioOf(ratio);
  return (srcW * Math.max(1, 1 / r)) / MIN_OUTPUT_EDGE;
}

/** Zoomt um `factor` um den Punkt (cx, cy) in Anteilen der Dialogbreite/-höhe. */
function zoomed(view: View, factor: number, cx: number, cy: number, srcW: number, ratio: CropRatio): View {
  const s = Math.min(maxZoom(srcW, ratio), Math.max(MIN_ZOOM, view.s * factor));
  const f = s / view.s;
  return { s, ox: cx - (cx - view.ox) * f, oy: cy - (cy - view.oy) * f };
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export type CropTarget = { base: StudioResult; ratio: CropRatio; frame?: CropFrame };

/**
 * Was der Dialog für ein Bild öffnet. Bei einem Zuschnitt ist das sein Ausgangsbild mit dem letzten Rahmen,
 * damit nie ein Zuschnitt vom Zuschnitt entsteht. `known` sind alle Bilder der Sitzung, auch frühere Versionen.
 */
export function cropTargetFor(result: StudioResult, known: StudioResult[]): CropTarget {
  const { crop, baseAssetId, aspectRatio } = result.recipe;
  const base = crop && known.find((other) => other.assetId === baseAssetId);
  if (!crop || !base) return { base: result, ratio: nearestRatio(result.width, result.height) };
  const { x, y, width, height } = crop;
  return { base, ratio: aspectRatio, frame: { x, y, width, height } };
}

export type CropDialogProps = { target: CropTarget; onClose: () => void };
export function CropDialog({ target, onClose }: CropDialogProps) {
  const slot = useSlot();
  const { text, error, cost, submitting, startCrop, previewUrl } = useStudio();
  const { Actions, Button, Dialog } = useStudioComponents();
  const { base } = target;
  const { width: srcW, height: srcH } = base;
  const [ratio, setRatio] = useState<CropRatio>(target.ratio);
  const [view, setView] = useState<View>(() =>
    frameToView(target.frame ?? fillFrame(srcW, srcH, target.ratio), srcW, srcH, target.ratio),
  );
  /** Sprünge gleiten. Beim Ziehen, Zoomen und Formatwechsel muss das Bild sofort folgen. */
  const [gliding, setGliding] = useState(false);
  // Als Zustand statt ref: Ein Dialog des Hosts fügt seinen Inhalt womöglich erst später ein
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; view: View; cx: number; cy: number } | null>(null);
  const snapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    stage?.focus();
    return () => {
      if (snapTimer.current) clearTimeout(snapTimer.current);
    };
  }, [stage]);

  /** Kanten, die nur haarscharf über das Bild ragen, rasten nach jeder Geste ein. */
  const snapSoon = () => {
    if (snapTimer.current) clearTimeout(snapTimer.current);
    snapTimer.current = setTimeout(() => {
      setGliding(true);
      setView((current) => {
        const snapped = snapFrame(viewToFrame(current, srcW, srcH, ratio));
        return frameToView(snapped, srcW, srcH, ratio);
      });
    }, 250);
  };

  const units = (clientX: number, clientY: number) => {
    const rect = stage!.getBoundingClientRect();
    return { cx: (clientX - rect.left) / rect.width, cy: (clientY - rect.top) / rect.height, cw: rect.width, ch: rect.height };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    setGliding(false);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const mid = units((a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
      pinch.current = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), view, cx: mid.cx, cy: mid.cy };
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const { view: start, cx, cy } = pinch.current;
      setView(zoomed(start, distance / pinch.current.distance, cx, cy, srcW, ratio));
    } else if (pointers.current.size === 1) {
      const { cw, ch } = units(event.clientX, event.clientY);
      setView((current) => ({
        ...current,
        ox: current.ox + (event.clientX - previous.x) / cw,
        oy: current.oy + (event.clientY - previous.y) / ch,
      }));
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) snapSoon();
  };

  // Mausrad ist hier nicht passiv, sonst lässt sich nicht verhindern, dass die Seite mitscrollt
  useEffect(() => {
    if (!stage) return;
    const onWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      setGliding(false);
      const { cx, cy } = units(event.clientX, event.clientY);
      setView((current) => zoomed(current, Math.exp(-event.deltaY * 0.0015), cx, cy, srcW, ratio));
      snapSoon();
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [stage, ratio, srcW, srcH]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const pan = 0.02;
    setGliding(true);
    // Jede Taste verlängert die Wartezeit, damit das Einrasten nicht gegen die Pfeiltasten arbeitet
    snapSoon();
    const zoom = event.key === "+" || event.key === "=" ? 1.1 : event.key === "-" || event.key === "_" ? 1 / 1.1 : 0;
    if (zoom) {
      event.preventDefault();
      setView((current) => zoomed(current, zoom, 0.5, 0.5, srcW, ratio));
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      setView((current) => ({ ...current, ox: current.ox + pan }));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setView((current) => ({ ...current, ox: current.ox - pan }));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setView((current) => ({ ...current, oy: current.oy + pan }));
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setView((current) => ({ ...current, oy: current.oy - pan }));
    }
  };

  const changeRatio = (next: CropRatio) => {
    // Ein noch ausstehendes Einrasten würde mit dem alten Format rechnen
    if (snapTimer.current) clearTimeout(snapTimer.current);
    setGliding(false);
    setRatio(next);
    // Startzustand nach jedem Formatwechsel ist „Füllen“
    setView(frameToView(fillFrame(srcW, srcH, next), srcW, srcH, next));
  };

  // Angezeigt und abgeschickt wird der eingerastete Rahmen, auch solange die Ansicht noch nicht eingerastet ist
  const frame = snapFrame(viewToFrame(view, srcW, srcH, ratio));
  const out = outputSize(frame, srcW, srcH);
  const extended = needsExtension(frame);
  const problem =
    Math.max(out.width, out.height) < MIN_OUTPUT_EDGE
      ? text.cropTooSmall
      : originalShare(frame) < MIN_ORIGINAL_SHARE
        ? text.cropTooLittle
        : undefined;
  const slider = Math.max(
    0,
    Math.min(1000, Math.round((1000 * Math.log(view.s / SLIDER_MIN)) / Math.log(maxZoom(srcW, ratio) / SLIDER_MIN))),
  );
  const onSlider = (value: number) => {
    setGliding(false);
    const targetZoom = SLIDER_MIN * Math.pow(maxZoom(srcW, ratio) / SLIDER_MIN, value / 1000);
    setView((current) => zoomed(current, targetZoom / current.s, 0.5, 0.5, srcW, ratio));
  };

  const glideTo = (next: CropFrame) => {
    setGliding(true);
    setView(frameToView(next, srcW, srcH, ratio));
  };

  const confirm = async () => {
    const accepted = await startCrop(base, ratio, {
      x: round6(frame.x),
      y: round6(frame.y),
      width: round6(frame.width),
      height: round6(frame.height),
    });
    if (accepted) onClose();
  };

  return (
    <Dialog label={text.cropTitle} onClose={onClose}>
      <div {...slot("crop")}>
        <div
          {...slot("crop-stage")}
          style={{ "--_ratio": ratioOf(ratio) } as CSSProperties}
          ref={setStage}
          tabIndex={0}
          role="application"
          aria-label={`${text.cropTitle}. ${text.cropHint}`}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <img
            {...slot("crop-image", gliding && "crop-image-gliding")}
            src={previewUrl(base.assetId, 1200)}
            alt=""
            draggable={false}
            style={{
              left: `${view.ox * 100}%`,
              top: `${view.oy * 100}%`,
              width: `${view.s * 100}%`,
              height: `${((view.s * srcH * ratioOf(ratio)) / srcW) * 100}%`,
            }}
          />
          {extended && <span {...slot("crop-added")}>{text.cropExtended}</span>}
        </div>
        <div {...slot("crop-controls")}>
          <div {...slot("formats", "crop-formats")} role="group" aria-label={text.format}>
            {CROP_RATIOS.map((candidate) => (
              <button
                key={candidate}
                {...slot("format", ratio === candidate && "format-selected")}
                type="button"
                aria-pressed={ratio === candidate}
                onClick={() => changeRatio(candidate)}
              >
                <i
                  {...slot("format-shape")}
                  style={{ aspectRatio: ratioOf(candidate), [ratioOf(candidate) >= 1 ? "width" : "height"]: "13px" }}
                />
                {candidate}
              </button>
            ))}
          </div>
          <div {...slot("crop-row")}>
            <Button
              tone="quiet"
              onClick={() => glideTo(fillFrame(srcW, srcH, ratio))}
            >
              {text.cropFill}
            </Button>
            <Button
              tone="quiet"
              onClick={() => glideTo(snapFrame(wholeFrame(srcW, srcH, ratio)))}
            >
              {text.cropWhole}
            </Button>
            <label {...slot("crop-zoom")}>
              <span>{text.cropZoom}</span>
              <input
                {...slot("crop-slider")}
                type="range"
                min={0}
                max={1000}
                value={slider}
                onChange={(event) => onSlider(Number(event.target.value))}
                onPointerUp={snapSoon}
                onKeyUp={snapSoon}
              />
            </label>
            <span {...slot("crop-size")}>
              {out.width} × {out.height} px
            </span>
          </div>
          {Math.max(out.width, out.height) < 800 && <p {...slot("crop-note")}>{text.cropSmall}</p>}
        </div>
      </div>
      <Actions
        error={problem ?? (error ? text.errors[error] : undefined)}
        hint={extended ? cost(1) : undefined}
        start={
          <Button tone="quiet" disabled={submitting} onClick={onClose}>
            {text.close}
          </Button>
        }
      >
        <Button tone="primary" busy={submitting} disabled={problem !== undefined} onClick={() => void confirm()}>
          {extended ? text.cropActionExtend : text.cropAction}
        </Button>
      </Actions>
    </Dialog>
  );
}
