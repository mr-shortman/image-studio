import { useEffect, useRef, useState } from "react";
import { ratioOf, type StudioResult } from "../contract/index.js";
import { describeReview } from "./ProposalStep.js";
import { Button, Heading, Icon, Photo } from "./ui.js";
import { isPlanned, isRunning, type Shot } from "./useWizard.js";
import { Actions, type StepProps } from "./Wizard.js";

export function VariantsStep(props: StepProps) {
  const { wizard, text, cost, finish, finishing } = props;
  const { state, approved, config, maxVariants, submitting } = wizard;
  const [large, setLarge] = useState<StudioResult | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);

  if (!approved) return null;
  const planned = state.shots.filter(isPlanned);
  const started = state.shots.some((shot) => !isPlanned(shot));
  const chosen = wizard.results.filter((result) => state.selected.includes(result.assetId));
  const unusedIdeas = text.variantIdeas.filter((idea) => !state.shots.some((shot) => shot.text === idea));
  const full = planned.length >= maxVariants;

  return (
    <>
      <main className="body">
        <Heading
          title={started ? text.pickTitle : text.planTitle}
          lead={started ? text.pickLead : text.planLead}
        />
        <ul className="grid" style={{ "--ratio": ratioOf(state.aspectRatio) } as React.CSSProperties}>
          <li>
            <ResultTile {...props} result={approved} label={text.approved} onEnlarge={setLarge} />
          </li>
          {state.shots.map((shot) => (
            <li key={shot.id}>
              {shot.variant?.result ? (
                <ResultTile {...props} result={shot.variant.result} label={shot.text || text.anyVariant} onEnlarge={setLarge} />
              ) : isPlanned(shot) ? (
                <PlannedTile {...props} shot={shot} focus={focusId === shot.id} />
              ) : (
                <PendingTile {...props} shot={shot} />
              )}
            </li>
          ))}
          <li>
            <button type="button" className="tile add" disabled={full} onClick={() => setFocusId(wizard.addShot(""))}>
              <span className="frame">
                <Icon name="plus" />
                {text.addVariant}
              </span>
            </button>
          </li>
        </ul>
        {unusedIdeas.length > 0 && !full && (
          <div className="chips">
            {unusedIdeas.map((idea) => (
              <button key={idea} type="button" onClick={() => wizard.addShot(idea)}>
                + {idea}
              </button>
            ))}
          </div>
        )}
      </main>
      <Actions
        error={wizard.error ? text.errors[wizard.error] : undefined}
        hint={cost(planned.length) ?? (config!.demo ? text.demo : undefined)}
        start={
          <Button tone="quiet" onClick={() => wizard.patch({ step: 2 })}>
            {text.back}
          </Button>
        }
      >
        {planned.length > 0 && (
          <Button tone="primary" busy={submitting} onClick={() => void wizard.createShots(planned)}>
            {text.createVariants(planned.length)}
          </Button>
        )}
        {started && (
          <Button
            tone={planned.length > 0 ? "plain" : "primary"}
            busy={finishing}
            disabled={chosen.length === 0}
            onClick={() => void finish(chosen)}
          >
            {chosen.length === 0 ? text.pickFirst : text.takeOver(chosen.length)}
          </Button>
        )}
      </Actions>
      {large && <Lightbox {...props} result={large} onClose={() => setLarge(null)} />}
    </>
  );
}

function ResultTile({ wizard, text, result, label, onEnlarge }: StepProps & {
  result: StudioResult;
  label: string;
  onEnlarge: (result: StudioResult) => void;
}) {
  const selected = wizard.state.selected.includes(result.assetId);
  return (
    <div className="tile">
      <button type="button" className="frame" aria-pressed={selected} aria-label={label} onClick={() => wizard.toggle(result.assetId)}>
        <Photo src={wizard.api.previewUrl(result.assetId, 480)} alt="" />
        <span className="tick">{selected && <Icon name="check" />}</span>
      </button>
      <button type="button" className="corner" aria-label={`${text.enlarge}: ${label}`} title={text.enlarge} onClick={() => onEnlarge(result)}>
        <Icon name="expand" />
      </button>
      <p>{label}</p>
      {result.review && (
        <p className="warning">
          {text.reviewNotice} {describeReview(result.review, text)}
        </p>
      )}
    </div>
  );
}

function PlannedTile({ wizard, text, shot, focus }: StepProps & { shot: Shot; focus: boolean }) {
  return (
    <div className="tile planned">
      <label className="frame">
        <textarea
          rows={1}
          autoFocus={focus}
          value={shot.text}
          maxLength={wizard.config!.limits.maxTextLength}
          placeholder={text.variantPlaceholder}
          aria-label={text.variantPlaceholder}
          onChange={(event) => wizard.editShot(shot.id, event.target.value)}
        />
      </label>
      <button type="button" className="corner" aria-label={`${text.removeVariant}: ${shot.text}`} title={text.removeVariant} onClick={() => wizard.removeShot(shot.id)}>
        <Icon name="close" />
      </button>
    </div>
  );
}

function PendingTile({ wizard, text, shot }: StepProps & { shot: Shot }) {
  const running = isRunning(shot);
  return (
    <div className="tile">
      <span className="frame">
        <img className={running ? "waiting" : "waiting still"} src={wizard.api.previewUrl(wizard.approved!.assetId, 480)} alt="" />
        {running ? (
          <span className="pill" role="status">
            <span className="spinner" />
            {text.working[shot.variant?.step ?? "generating"]}
          </span>
        ) : (
          <Button busy={wizard.submitting} onClick={() => void wizard.createShots([shot])}>
            <Icon name="retry" />
            {text.retry}
          </Button>
        )}
      </span>
      <p>{shot.text || text.anyVariant}</p>
      {!running && <p className="error">{text.errors[shot.variant?.error ?? "internal"]}</p>}
    </div>
  );
}

/** Großes Bild neben dem Originalfoto, um Blüten und Schrift zu prüfen. */
function Lightbox({ wizard, text, result, onClose }: StepProps & { result: StudioResult; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { photoAssetId, selected } = wizard.state;
  const isSelected = selected.includes(result.assetId);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      aria-label={text.enlarge}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current?.close()}
    >
      <div className="lightbox">
        {photoAssetId && (
          <figure>
            <Photo src={wizard.api.previewUrl(photoAssetId, 1200)} alt="" />
            <figcaption>{text.original}</figcaption>
          </figure>
        )}
        <figure>
          <Photo src={wizard.api.previewUrl(result.assetId, 1200)} alt="" />
          <figcaption>
            {result.width} × {result.height} px
          </figcaption>
        </figure>
      </div>
      <footer className="actions">
        <Button tone="quiet" onClick={() => dialog.current?.close()}>
          {text.close}
        </Button>
        <span className="spacer" />
        <Button tone={isSelected ? "plain" : "primary"} aria-pressed={isSelected} onClick={() => wizard.toggle(result.assetId)}>
          {isSelected && <Icon name="check" />}
          {isSelected ? text.selected : text.select}
        </Button>
      </footer>
    </dialog>
  );
}
