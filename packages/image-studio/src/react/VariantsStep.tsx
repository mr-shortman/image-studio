import { useState, type CSSProperties } from "react";
import { ratioOf, type StudioResult } from "../contract/index.js";
import { useSlot, useStudio, useStudioComponents } from "./context.js";
import { isPlanned, isRunning, type Shot } from "./useWizard.js";

export function VariantsStep() {
  const slot = useSlot();
  const studio = useStudio();
  const { Actions, Button, Heading, Icon, Lightbox, PendingTile, PlannedTile, ResultTile, Suggestions } =
    useStudioComponents();
  const { text, state, approved, chosen, config, cost } = studio;
  const [large, setLarge] = useState<StudioResult | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);

  if (!approved) return null;
  const planned = state.shots.filter(isPlanned);
  const started = state.shots.some((shot) => !isPlanned(shot));
  const unusedIdeas = text.variantIdeas.filter((idea) => !state.shots.some((shot) => shot.text === idea));
  const full = planned.length >= studio.maxVariants;

  return (
    <>
      <div {...slot("body")}>
        <Heading title={started ? text.pickTitle : text.planTitle} lead={started ? text.pickLead : text.planLead} />
        <ul {...slot("grid")} style={{ "--_ratio": ratioOf(state.aspectRatio) } as CSSProperties}>
          <li {...slot("grid-item")}>
            <ResultTile result={approved} label={text.approved} onEnlarge={() => setLarge(approved)} />
          </li>
          {state.shots.map((shot) => {
            const result = shot.variant?.result;
            return (
              <li key={shot.id} {...slot("grid-item")}>
                {result ? (
                  <ResultTile result={result} label={shot.text || text.anyVariant} onEnlarge={() => setLarge(result)} />
                ) : isPlanned(shot) ? (
                  <PlannedTile shot={shot} autoFocus={focusId === shot.id} />
                ) : (
                  <PendingTile shot={shot} />
                )}
              </li>
            );
          })}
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
        hint={cost(planned.length) ?? (config!.demo ? text.demo : undefined)}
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
        {started && (
          <Button
            tone={planned.length > 0 ? "plain" : "primary"}
            busy={studio.finishing}
            disabled={chosen.length === 0}
            onClick={() => void studio.finish()}
          >
            {chosen.length === 0 ? text.pickFirst : text.takeOver(chosen.length)}
          </Button>
        )}
      </Actions>
      {large && <Lightbox result={large} onClose={() => setLarge(null)} />}
    </>
  );
}

export type ResultTileProps = { result: StudioResult; label: string; onEnlarge: () => void };
export function ResultTile({ result, label, onEnlarge }: ResultTileProps) {
  const slot = useSlot();
  const { text, state, toggle, previewUrl, describeReview } = useStudio();
  const { Icon, Photo } = useStudioComponents();
  const selected = state.selected.includes(result.assetId);
  return (
    <div {...slot("tile", selected && "tile-selected")}>
      <button
        {...slot("tile-frame")}
        type="button"
        aria-pressed={selected}
        aria-label={label}
        onClick={() => toggle(result.assetId)}
      >
        <Photo {...slot("tile-image")} src={previewUrl(result.assetId, 480)} alt="" />
        <span {...slot("tile-tick")}>{selected && <Icon name="check" />}</span>
      </button>
      <button
        {...slot("tile-corner")}
        type="button"
        aria-label={`${text.enlarge}: ${label}`}
        title={text.enlarge}
        onClick={onEnlarge}
      >
        <Icon name="expand" />
      </button>
      <p {...slot("tile-label")}>{label}</p>
      {result.review && (
        <p {...slot("tile-warning")}>
          {text.reviewNotice} {describeReview(result.review)}
        </p>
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
  const { text, approved, submitting, createShots, previewUrl } = useStudio();
  const { Button, Icon, Status } = useStudioComponents();
  const running = isRunning(shot);
  return (
    <div {...slot("tile", "tile-pending")}>
      <span {...slot("tile-frame")}>
        <img
          {...slot("tile-image", "waiting", !running && "waiting-still")}
          src={previewUrl(approved!.assetId, 480)}
          alt=""
        />
        {running ? (
          <Status>{text.working[shot.variant?.step ?? "generating"]}</Status>
        ) : (
          <Button busy={submitting} onClick={() => void createShots([shot])}>
            <Icon name="retry" />
            {text.retry}
          </Button>
        )}
      </span>
      <p {...slot("tile-label")}>{shot.text || text.anyVariant}</p>
      {!running && <p {...slot("tile-error")}>{text.errors[shot.variant?.error ?? "internal"]}</p>}
    </div>
  );
}

export type LightboxProps = { result: StudioResult; onClose: () => void };
/** Großes Bild neben dem Originalfoto, um Blüten und Schrift zu prüfen. */
export function Lightbox({ result, onClose }: LightboxProps) {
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
        <Button tone={selected ? "plain" : "primary"} aria-pressed={selected} onClick={() => toggle(result.assetId)}>
          {selected && <Icon name="check" />}
          {selected ? text.selected : text.select}
        </Button>
      </Actions>
    </Dialog>
  );
}
