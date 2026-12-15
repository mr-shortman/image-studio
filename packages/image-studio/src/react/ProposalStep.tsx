import { useState } from "react";
import { ratioOf, type Review } from "../contract/index.js";
import type { Strings } from "./strings.js";
import { Button, Heading, Photo } from "./ui.js";
import { isRunning } from "./useWizard.js";
import { Actions, type StepProps } from "./Wizard.js";

export const describeReview = (review: Review, text: Strings) =>
  [
    review.added.length ? text.reviewAdded(review.added.join(", ")) : "",
    review.missing.length ? text.reviewMissing(review.missing.join(", ")) : "",
  ]
    .filter(Boolean)
    .join("; ");

export function ProposalStep({ wizard, text, cost, finish, finishing }: StepProps) {
  const { state, patch, current, api, submitting, config } = wizard;
  const [wish, setWish] = useState("");
  const [showPhoto, setShowPhoto] = useState(false);
  if (!current) return null;

  const running = isRunning(current);
  const result = current.variant?.result;
  const previous = state.versions[state.versions.indexOf(current) - 1]?.variant?.result;
  const { photoAssetId } = state;
  const finished = state.versions.filter((shot) => shot.variant?.result);

  const refine = async (change: string) => {
    if (!change.trim()) return;
    setShowPhoto(false);
    if (await wizard.refine(change.trim())) setWish("");
  };
  const fix = (review: Review) =>
    refine(
      [
        review.added.length ? text.fixAdded(review.added.join(", ")) : "",
        review.missing.length ? text.fixMissing(review.missing.join(", ")) : "",
      ].join(" "),
    );

  const heading = running
    ? { title: previous ? text.changingTitle : text.creatingTitle, lead: text.creatingLead }
    : result
      ? { title: text.proposalTitle, lead: text.proposalLead }
      : { title: text.failedTitle, lead: text.errors[current.variant?.error ?? "internal"] };

  return (
    <>
      <main className="body">
        <Heading {...heading} />
        <div className="editor">
        <div className="stage" style={{ "--ratio": ratioOf(state.aspectRatio) } as React.CSSProperties}>
          {result ? (
            <>
              <Photo
                key={showPhoto ? "photo" : result.assetId}
                className={showPhoto ? "contain" : ""}
                src={api.previewUrl(showPhoto ? photoAssetId! : result.assetId, 1200)}
                alt={showPhoto ? text.original : current.text || text.approved}
              />
              {photoAssetId && (
                <button
                  type="button"
                  className="inset"
                  aria-pressed={showPhoto}
                  aria-label={showPhoto ? text.showResult : text.showPhoto}
                  onClick={() => setShowPhoto(!showPhoto)}
                >
                  <img src={api.previewUrl(showPhoto ? result.assetId : photoAssetId, 480)} alt="" />
                  <span>{showPhoto ? text.showResult : text.original}</span>
                </button>
              )}
            </>
          ) : (
            // Die leere Kulisse oder das letzte Bild steht schon da, das neue blendet darin auf
            <img
              className={running ? "waiting" : "waiting still"}
              src={previous ? api.previewUrl(previous.assetId, 1200) : api.lookUrl(state.lookId!)}
              alt=""
            />
          )}
          {running && (
            <span className="pill" role="status">
              <span className="spinner" />
              {text.working[current.variant?.step ?? "generating"]}
            </span>
          )}
        </div>

        {/* Während ein Bild entsteht, bleibt die Spalte stehen, damit nichts springt */}
        <div className="side" inert={!result} data-idle={!result}>
          {result?.review && (
            <div className="notice" role="alert">
              <p>
                <strong>{text.reviewNotice}</strong> {describeReview(result.review, text)}
              </p>
              <Button busy={submitting} onClick={() => void fix(result.review!)}>
                {text.fix}
              </Button>
            </div>
          )}
          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault();
              void refine(wish);
            }}
          >
            <label htmlFor="wish">{text.refinePlaceholder}</label>
            <div className="prompt">
              <input
                id="wish"
                value={wish}
                maxLength={config!.limits.maxTextLength}
                placeholder={text.refineExample}
                onChange={(event) => setWish(event.target.value)}
              />
              <Button type="submit" busy={submitting} disabled={!wish.trim()}>
                {text.refine}
              </Button>
            </div>
            <div className="chips">
              {text.refineIdeas.map((idea) => (
                <button key={idea} type="button" disabled={submitting} onClick={() => void refine(idea)}>
                  {idea}
                </button>
              ))}
            </div>
          </form>
          {finished.length > 1 && (
            <div className="versions" role="group" aria-label={text.versions}>
              <span>{text.versions}</span>
              <div>
                {finished.map((shot, i) => (
                  <button
                    key={shot.id}
                    type="button"
                    aria-label={text.version(i + 1)}
                    title={shot.text || text.version(i + 1)}
                    aria-pressed={shot === current}
                    onClick={() => {
                      setShowPhoto(false);
                      patch({ currentId: shot.id });
                    }}
                  >
                    <img src={api.previewUrl(shot.variant!.result!.assetId, 480)} alt="" />
                  </button>
                ))}
              </div>
            </div>
          )}
          <Button tone="quiet" className="only" busy={finishing} onClick={() => result && void finish([result])}>
            {text.useOnly}
          </Button>
        </div>
        </div>
      </main>
      <Actions
        error={wizard.error ? text.errors[wizard.error] : undefined}
        hint={config!.demo ? text.demo : !result && !running ? cost(1) : undefined}
        start={
          <Button tone="quiet" onClick={() => patch({ step: 1 })}>
            {text.back}
          </Button>
        }
      >
        {current.variant?.status === "failed" ? (
          <Button tone="primary" busy={submitting} onClick={() => void wizard.retryVersion()}>
            {text.retry}
          </Button>
        ) : (
          result && (
            <Button tone="primary" onClick={wizard.approve}>
              {text.toVariants}
            </Button>
          )
        )}
      </Actions>
    </>
  );
}
