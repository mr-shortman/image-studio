import { useId, useState, type CSSProperties } from "react";
import { ratioOf } from "../contract/index.js";
import { useSlot, useStudio, useStudioComponents } from "./context.js";
import type { Studio } from "./useImageStudio.js";
import { isRunning } from "./useWizard.js";

/** Das Bild, aus dem die gezeigte Version entstanden ist. */
const previousResult = ({ state, current }: Studio) =>
  current && state.versions[state.versions.indexOf(current) - 1]?.variant?.result;

export function ProposalStep() {
  const slot = useSlot();
  const studio = useStudio();
  const { Actions, Button, Heading, RefineForm, Stage, Versions } = useStudioComponents();
  const { text, current, submitting, finishing, config, features } = studio;
  if (!current) return null;

  const running = isRunning(current);
  const result = current.variant?.result;
  const heading = running
    ? { title: previousResult(studio) ? text.changingTitle : text.creatingTitle, lead: text.creatingLead }
    : result
      ? { title: text.proposalTitle, lead: text.proposalLead }
      : { title: text.failedTitle, lead: text.errors[current.variant?.error ?? "internal"] };

  return (
    <>
      <div {...slot("body")}>
        <Heading {...heading} />
        <div {...slot("editor")}>
          <Stage key={current.id} />
          {/* Während ein Bild entsteht, bleibt die Spalte stehen, damit nichts springt */}
          <div {...slot("side", !result && "side-idle")} inert={!result}>
            {result?.review && (
              <div {...slot("notice")} role="alert">
                <p {...slot("notice-text")}>
                  <strong {...slot("notice-label")}>{text.reviewNotice}</strong> {studio.describeReview(result.review)}
                </p>
                <Button busy={submitting} onClick={() => void studio.fixReview(result.review!)}>
                  {text.fix}
                </Button>
              </div>
            )}
            <RefineForm />
            <Versions />
            {features.variants && (
              <Button
                tone="quiet"
                {...slot("use-only")}
                busy={finishing}
                onClick={() => result && void studio.finish([result])}
              >
                {text.useOnly}
              </Button>
            )}
          </div>
        </div>
      </div>
      <Actions
        error={studio.error ? text.errors[studio.error] : undefined}
        hint={config!.demo ? text.demo : !result && !running ? studio.cost(1) : undefined}
        start={
          <Button tone="quiet" onClick={() => studio.goTo(1)}>
            {text.back}
          </Button>
        }
      >
        {current.variant?.status === "failed" ? (
          <Button tone="primary" busy={submitting} onClick={() => void studio.retryVersion()}>
            {text.retry}
          </Button>
        ) : result && features.variants ? (
          <Button tone="primary" onClick={studio.approve}>
            {text.toVariants}
          </Button>
        ) : (
          result && (
            <Button tone="primary" busy={finishing} onClick={() => void studio.finish([result])}>
              {text.takeOver(1)}
            </Button>
          )
        )}
      </Actions>
    </>
  );
}

/** Das Bild der gezeigten Version, umschaltbar auf das eigene Foto. */
export function Stage() {
  const slot = useSlot();
  const studio = useStudio();
  const { Photo, Status } = useStudioComponents();
  const [showPhoto, setShowPhoto] = useState(false);
  const { text, state, current, previewUrl } = studio;
  const { photoAssetId } = state;
  if (!current) return null;

  const running = isRunning(current);
  const result = current.variant?.result;
  const previous = previousResult(studio);
  return (
    <div {...slot("stage")} style={{ "--_ratio": ratioOf(state.aspectRatio) } as CSSProperties}>
      {result ? (
        <>
          <Photo
            key={showPhoto ? "photo" : result.assetId}
            {...slot("stage-image", showPhoto && "stage-image-contained")}
            src={previewUrl(showPhoto ? photoAssetId! : result.assetId, 1200)}
            alt={showPhoto ? text.original : current.text || text.approved}
          />
          {photoAssetId && (
            <button
              {...slot("compare")}
              type="button"
              aria-pressed={showPhoto}
              aria-label={showPhoto ? text.showResult : text.showPhoto}
              onClick={() => setShowPhoto(!showPhoto)}
            >
              <img {...slot("compare-image")} src={previewUrl(showPhoto ? result.assetId : photoAssetId, 480)} alt="" />
              <span {...slot("compare-label")}>{showPhoto ? text.showResult : text.original}</span>
            </button>
          )}
        </>
      ) : (
        // Die leere Kulisse oder das letzte Bild steht schon da, das neue blendet darin auf
        <img
          {...slot("stage-image", "waiting", !running && "waiting-still")}
          src={previous ? previewUrl(previous.assetId, 1200) : studio.lookUrl(state.lookId!)}
          alt=""
        />
      )}
      {running && <Status>{text.working[current.variant?.step ?? "generating"]}</Status>}
    </div>
  );
}

export function RefineForm() {
  const slot = useSlot();
  const { text, config, submitting, refine } = useStudio();
  const { Button, Suggestions, TextField } = useStudioComponents();
  const [wish, setWish] = useState("");
  const id = useId();
  const submit = async (change: string) => {
    if (change.trim() && (await refine(change.trim()))) setWish("");
  };
  return (
    <form
      {...slot("refine")}
      onSubmit={(event) => {
        event.preventDefault();
        void submit(wish);
      }}
    >
      <label {...slot("refine-label")} htmlFor={id}>
        {text.refinePlaceholder}
      </label>
      <div {...slot("refine-row")}>
        <TextField
          id={id}
          value={wish}
          maxLength={config!.limits.maxTextLength}
          placeholder={text.refineExample}
          onChange={setWish}
        />
        <Button type="submit" busy={submitting} disabled={!wish.trim()}>
          {text.refine}
        </Button>
      </div>
      <Suggestions items={text.refineIdeas} disabled={submitting} onPick={(idea) => void submit(idea)} />
    </form>
  );
}

export function Versions() {
  const slot = useSlot();
  const { text, state, current, previewUrl, showVersion } = useStudio();
  const finished = state.versions.filter((shot) => shot.variant?.result);
  if (finished.length < 2) return null;
  return (
    <div {...slot("versions")} role="group" aria-label={text.versions}>
      <span {...slot("versions-label")}>{text.versions}</span>
      <div {...slot("versions-list")}>
        {finished.map((shot, i) => (
          <button
            key={shot.id}
            {...slot("version", shot === current && "version-selected")}
            type="button"
            aria-label={text.version(i + 1)}
            title={shot.text || text.version(i + 1)}
            aria-pressed={shot === current}
            onClick={() => showVersion(shot.id)}
          >
            <img {...slot("version-image")} src={previewUrl(shot.variant!.result!.assetId, 480)} alt="" />
          </button>
        ))}
      </div>
    </div>
  );
}
