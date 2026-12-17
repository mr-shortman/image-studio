import { useRef, useState, type CSSProperties } from "react";
import { isPlanned, isRunning, ratioOf, type Shot, type StudioResult } from "../contract/index.js";
import { useSlot, useStudio, useStudioComponents } from "./context.js";
import { cropTargetFor, type CropTarget } from "./CropDialog.js";
import { Presence, preload, useGlide, useSettled } from "./motion.js";

export function VariantsStep() {
  const slot = useSlot();
  const studio = useStudio();
  const { Actions, Button, CropDialog, Heading, Icon, Lightbox, ResultTile, Suggestions } =
    useStudioComponents();
  const { text, state, approved, chosen, config, cost, maxImages } = studio;
  const [large, setLarge] = useState<StudioResult | null>(null);
  const [cropTarget, setCropTarget] = useState<CropTarget | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const grid = useRef<HTMLUListElement>(null);
  useGlide(grid);

  if (!approved) return null;
  const planned = state.shots.filter(isPlanned);
  const started = state.shots.some((shot) => !isPlanned(shot));
  const unusedIdeas = studio.ideas.filter((idea) => !state.shots.some((shot) => shot.text === idea));
  const full = planned.length >= studio.maxVariants;
  const tooMany = maxImages !== undefined && chosen.length > maxImages;
  const progress = progressOf(state.shots);
  const finding = studio.pendingIdeas > 0;
  const lead = finding ? text.findingIdeas : !started ? text.planLead : progress ? text.variantsProgress(progress.done, progress.total) : text.pickLead;

  const openCrop = (result: StudioResult) => {
    // Ein Fehler aus einer früheren Aktion gehört nicht in den Dialog
    studio.clearError();
    setLarge(null);
    const versions = state.versions.flatMap((version) => version.variant?.result ?? []);
    setCropTarget(cropTargetFor(result, [...studio.results, ...versions]));
  };

  return (
    <>
      <div {...slot("body")}>
        <Heading title={started ? text.pickTitle : text.planTitle} lead={lead} />
        <ul {...slot("grid")} ref={grid} style={{ "--_ratio": ratioOf(approved.recipe.aspectRatio) } as CSSProperties}>
          <li {...slot("grid-item")}>
            <ResultTile
              result={approved}
              label={text.approved}
              onEnlarge={() => setLarge(approved)}
              onCrop={() => openCrop(approved)}
            />
          </li>
          {state.shots.map((shot) => (
            <li key={shot.id} {...slot("grid-item")}>
              <ShotTile shot={shot} autoFocus={focusId === shot.id} onEnlarge={setLarge} onCrop={openCrop} />
            </li>
          ))}
          {Array.from({ length: studio.pendingIdeas }, (_, i) => (
            <li key={`idea-${i}`} {...slot("grid-item")} aria-hidden="true">
              <div {...slot("tile", "tile-planned", "tile-idea")}>
                <span {...slot("tile-frame")}>
                  <span {...slot("tile-idea-line")} />
                </span>
              </div>
            </li>
          ))}
          <li {...slot("grid-item")}>
            <button
              {...slot("tile", "tile-add")}
              type="button"
              disabled={full}
              onClick={() => setFocusId(studio.addShot(""))}
            >
              <span {...slot("tile-frame")}>
                <Icon name="plus" />
                {text.addVariant}
              </span>
            </button>
          </li>
        </ul>
        {!full && <Suggestions adding items={unusedIdeas} onPick={studio.addShot} />}
      </div>
      <Actions
        error={studio.error ? text.errors[studio.error] : undefined}
        hint={
          tooMany
            ? text.pickFewer(maxImages)
            : (cost(planned.length || studio.pendingIdeas) ?? (config!.demo ? text.demo : undefined))
        }
        start={
          <Button tone="quiet" onClick={() => studio.goTo(2)}>
            {text.back}
          </Button>
        }
      >
        {planned.length > 0 && (
          <Button tone="primary" busy={studio.submitting} onClick={() => void studio.createShots(planned)}>
            {text.createVariants(planned.length)}
          </Button>
        )}
        {finding && planned.length === 0 && (
          <Button tone="primary" busy>
            {text.createVariants(studio.pendingIdeas)}
          </Button>
        )}
        {started && (
          <Button
            tone={planned.length > 0 || finding ? "plain" : "primary"}
            busy={studio.finishing}
            disabled={chosen.length === 0 || tooMany}
            onClick={() => void studio.finish()}
          >
            {chosen.length === 0 ? text.pickFirst : text.takeOver(chosen.length)}
          </Button>
        )}
      </Actions>
      {/* Reihenfolge zählt: Die Großansicht schließt, bevor der Zuschnitt öffnet. So kehrt der Fokus danach zur Kachel zurück */}
      <Presence>
        {large && <Lightbox result={large} onClose={() => setLarge(null)} onCrop={() => openCrop(large)} />}
      </Presence>
      <Presence>
        {cropTarget && (
          <CropDialog
            target={cropTarget}
            onClose={() => {
              setCropTarget(null);
              studio.clearError();
            }}
          />
        )}
      </Presence>
    </>
  );
}

/** Wie viele Bilder der laufenden Aufträge schon fertig sind. Nichts, wenn nur eines oder keines entsteht. */
function progressOf(shots: readonly Shot[]): { done: number; total: number } | undefined {
  const running = shots.filter(isRunning);
  const jobs = new Set(running.flatMap((shot) => shot.jobId ?? []));
  const total = shots.filter((shot) => isRunning(shot) || (shot.jobId !== undefined && jobs.has(shot.jobId))).length;
  return running.length > 0 && total > 1 ? { done: total - running.length, total } : undefined;
}

/** Was unter einem Bild zu sehen ist, solange es entsteht. */
const sourceOf = (shot: Shot, approved: StudioResult) => shot.crop?.baseAssetId ?? shot.baseAssetId ?? approved.assetId;

/** Eine Kachel von der Idee bis zum Bild. Ein neues Bild löst das vorige erst ab, wenn es geladen ist. */
function ShotTile(props: {
  shot: Shot;
  autoFocus: boolean;
  onEnlarge: (result: StudioResult) => void;
  onCrop: (result: StudioResult) => void;
}) {
  const { text, approved, previewUrl } = useStudio();
  const { PendingTile, PlannedTile, ResultTile } = useStudioComponents();
  const { result: finished, previewAssetId } = props.shot.variant ?? {};
  const image = finished?.assetId ?? previewAssetId;
  const shot = useSettled(props.shot, image && previewUrl(image, 480));
  const [pendingAtStart] = useState(!finished);
  const result = shot.variant?.result;
  if (result) {
    return (
      <ResultTile
        result={result}
        label={shot.crop?.ratio ?? (shot.text || text.anyVariant)}
        placeholder={pendingAtStart ? previewUrl(shot.variant?.previewAssetId ?? sourceOf(shot, approved!), 480) : undefined}
        onEnlarge={() => props.onEnlarge(result)}
        onCrop={() => props.onCrop(result)}
      />
    );
  }
  return isPlanned(shot) ? <PlannedTile shot={shot} autoFocus={props.autoFocus} /> : <PendingTile shot={shot} />;
}

export type ResultTileProps = {
  result: StudioResult;
  label: string;
  /** Vorlage, über der das gerade fertige Bild aufblendet. */
  placeholder?: string;
  onEnlarge: () => void;
  onCrop: () => void;
};
export function ResultTile({ result, label, placeholder, onEnlarge, onCrop }: ResultTileProps) {
  const slot = useSlot();
  const { text, state, submitting, toggle, previewUrl, describeReview, correctResult } = useStudio();
  const { Button, Icon, Photo } = useStudioComponents();
  const selected = state.selected.includes(result.assetId);
  // Einen Zuschnitt korrigiert man an seinem Ausgangsbild, eine Korrektur ist nur einmal nötig
  const fixable =
    result.recipe.task !== "crop" && !state.shots.some(({ baseAssetId }) => baseAssetId === result.assetId);
  // Großansicht und Zuschnitt zeigen das größere Bild. Es lädt schon, wenn der Zeiger auf die Kachel kommt
  const prepare = () => void preload(previewUrl(result.assetId, 1200));
  return (
    <div
      onPointerEnter={prepare}
      onFocus={prepare}
      {...slot("tile", selected && "tile-selected")}
      // Zuschnitte haben ihr eigenes Format
      style={{ "--_ratio": result.width / result.height } as CSSProperties}
    >
      <button
        {...slot("tile-frame")}
        type="button"
        aria-pressed={selected}
        aria-label={label}
        onClick={() => toggle(result.assetId)}
      >
        {placeholder && <img {...slot("tile-image")} src={placeholder} alt="" />}
        <Photo {...slot("tile-image", placeholder && "revealed")} src={previewUrl(result.assetId, 480)} alt="" />
        <span {...slot("tile-tick")}>{selected && <Icon name="check" />}</span>
      </button>
      <span {...slot("tile-corners")}>
        <button
          {...slot("tile-corner")}
          type="button"
          aria-label={`${text.enlarge}: ${label}`}
          title={text.enlarge}
          onClick={onEnlarge}
        >
          <Icon name="expand" />
        </button>
        <button
          {...slot("tile-corner")}
          type="button"
          aria-label={`${text.crop}: ${label}`}
          title={text.crop}
          onClick={onCrop}
        >
          <Icon name="crop" />
        </button>
      </span>
      <p {...slot("tile-label")} title={label}>
        {label}
      </p>
      {result.review && (
        <p {...slot("tile-warning")}>
          {text.reviewNotice} {describeReview(result.review)}
        </p>
      )}
      {result.review && fixable && (
        <Button {...slot("tile-fix")} disabled={submitting} onClick={() => void correctResult(result)}>
          {text.fix}
        </Button>
      )}
    </div>
  );
}

export type PlannedTileProps = { shot: Shot; autoFocus: boolean };
export function PlannedTile({ shot, autoFocus }: PlannedTileProps) {
  const slot = useSlot();
  const { text, config, editShot, removeShot } = useStudio();
  const { Icon, TextField } = useStudioComponents();
  return (
    <div {...slot("tile", "tile-planned")}>
      <label {...slot("tile-frame")}>
        <TextField
          rows={1}
          autoFocus={autoFocus}
          value={shot.text}
          maxLength={config!.limits.maxTextLength}
          placeholder={text.variantPlaceholder}
          label={text.variantPlaceholder}
          onChange={(value) => editShot(shot.id, value)}
        />
      </label>
      <button
        {...slot("tile-corner")}
        type="button"
        aria-label={`${text.removeVariant}: ${shot.text}`}
        title={text.removeVariant}
        onClick={() => removeShot(shot.id)}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

export type PendingTileProps = { shot: Shot };
/** Entsteht gerade oder ist fehlgeschlagen. */
export function PendingTile({ shot }: PendingTileProps) {
  const slot = useSlot();
  const { text, approved, submitting, createShots, restartCorrection, restartCrop, previewUrl } = useStudio();
  const { Button, Icon, Photo, Status } = useStudioComponents();
  const running = isRunning(shot);
  /** Das Bild ist schon da, wird aber noch geprüft oder korrigiert. */
  const early = running ? shot.variant?.previewAssetId : undefined;
  const label = shot.crop?.ratio ?? (shot.text || text.anyVariant);
  const restart = () => (shot.crop ? restartCrop(shot) : shot.baseAssetId ? restartCorrection(shot) : createShots([shot]));
  return (
    <div
      {...slot("tile", "tile-pending")}
      // Ein Zuschnitt hat schon beim Entstehen sein eigenes Format, sonst spränge die Kachel am Ende
      style={shot.crop && ({ "--_ratio": ratioOf(shot.crop.ratio) } as CSSProperties)}
    >
      <span {...slot("tile-frame", running && !early && "working", early && "tile-checking")}>
        <img
          {...slot("tile-image", "waiting", !running && "waiting-still")}
          // Beim Zuschnitt steht das Ausgangsbild darunter, nicht das freigegebene Bild
          src={previewUrl(sourceOf(shot, approved!), 480)}
          alt=""
        />
        {early && <Photo {...slot("tile-image", "revealed")} src={previewUrl(early, 480)} alt="" />}
        {running ? (
          <Status>{text.working[shot.variant?.step ?? "generating"]}</Status>
        ) : (
          <Button
            {...slot("tile-retry")}
            busy={submitting}
            onClick={() => void restart()}
          >
            <Icon name="retry" />
            {text.retry}
          </Button>
        )}
      </span>
      <p {...slot("tile-label")} title={label}>
        {label}
      </p>
      {!running && <p {...slot("tile-error")}>{text.errors[shot.variant?.error ?? "internal"]}</p>}
    </div>
  );
}

export type LightboxProps = { result: StudioResult; onClose: () => void; onCrop: () => void };
/** Großes Bild neben dem Originalfoto, um Blüten und Schrift zu prüfen. */
export function Lightbox({ result, onClose, onCrop }: LightboxProps) {
  const slot = useSlot();
  const { text, state, toggle, previewUrl } = useStudio();
  const { Actions, Button, Dialog, Icon, Photo } = useStudioComponents();
  const { photoAssetId } = state;
  const selected = state.selected.includes(result.assetId);
  return (
    <Dialog label={text.enlarge} onClose={onClose}>
      <div {...slot("lightbox")}>
        {photoAssetId && (
          <figure {...slot("lightbox-item", "lightbox-photo")}>
            <Photo {...slot("lightbox-image")} src={previewUrl(photoAssetId, 1200)} alt="" />
            <figcaption {...slot("lightbox-caption")}>{text.original}</figcaption>
          </figure>
        )}
        <figure {...slot("lightbox-item")}>
          <Photo {...slot("lightbox-image")} src={previewUrl(result.assetId, 1200)} alt="" />
          <figcaption {...slot("lightbox-caption")}>
            {result.width} × {result.height} px
          </figcaption>
        </figure>
      </div>
      <Actions
        start={
          <Button tone="quiet" onClick={onClose}>
            {text.close}
          </Button>
        }
      >
        <Button onClick={onCrop}>
          <Icon name="crop" />
          {text.crop}
        </Button>
        <Button tone={selected ? "plain" : "primary"} aria-pressed={selected} onClick={() => toggle(result.assetId)}>
          {selected && <Icon name="check" />}
          {selected ? text.selected : text.select}
        </Button>
      </Actions>
    </Dialog>
  );
}
