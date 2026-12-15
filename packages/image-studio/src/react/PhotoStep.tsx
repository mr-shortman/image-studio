import { ASPECT_RATIOS, ratioOf } from "../contract/index.js";
import { Button, FileButton, Heading, Icon, Photo, useDrop } from "./ui.js";
import { Actions, type StepProps } from "./Wizard.js";

export function PhotoStep({ wizard, text, locale, cost }: StepProps) {
  const { state, patch, upload, api, config, error, choosePhoto } = wizard;
  const drop = useDrop((file) => void choosePhoto(file));
  const message = error ? text.errors[error] : undefined;

  if (!state.photoAssetId && !upload && !state.withoutPhoto) {
    return (
      <main className="body">
        <Heading title={text.photoTitle} lead={text.photoLead} />
        <div className="drop" {...drop}>
          <Icon name="photo" />
          <p>{text.drop}</p>
          <FileButton tone="primary" onFile={(file) => void choosePhoto(file)}>
            {text.choosePhoto}
          </FileButton>
          {message && (
            <p className="error" role="alert">
              {message}
            </p>
          )}
        </div>
        <Button tone="quiet" className="below" onClick={() => patch({ withoutPhoto: true })}>
          {text.withoutPhoto}
        </Button>
      </main>
    );
  }

  const free = state.withoutPhoto && !state.photoAssetId && !upload;
  const textField = (
    <textarea
      rows={free ? 4 : 2}
      maxLength={config!.limits.maxTextLength}
      value={state.text}
      placeholder={free ? text.describePlaceholder : text.wishPlaceholder}
      aria-label={free ? text.describeTitle : text.wish}
      onChange={(event) => patch({ text: event.target.value })}
    />
  );

  return (
    <>
      <main className="body">
        <Heading title={free ? text.describeTitle : text.readyTitle} lead={free ? text.describeLead : text.readyLead} />
        <div className="setup" {...drop}>
          {free ? (
            <div className="describe">
              {textField}
              <Button tone="quiet" onClick={() => patch({ withoutPhoto: false, text: "" })}>
                {text.withPhoto}
              </Button>
            </div>
          ) : (
            <figure className="source">
              <img src={upload?.previewUrl ?? api.previewUrl(state.photoAssetId!, 1200)} alt={text.original} />
              <figcaption>
                {upload ? (
                  <span className="pill" role="status">
                    {text.uploading}
                  </span>
                ) : (
                  <FileButton onFile={(file) => void choosePhoto(file)}>{text.changePhoto}</FileButton>
                )}
              </figcaption>
            </figure>
          )}
          <div className="choices">
            <fieldset>
              <legend>{text.look}</legend>
              <div className="looks">
                {config!.looks.map((look) => (
                  <button
                    key={look.id}
                    type="button"
                    className="look"
                    aria-pressed={state.lookId === look.id}
                    onClick={() => patch({ lookId: look.id })}
                  >
                    <Photo src={api.lookUrl(look.id)} alt="" />
                    {look.label[locale]}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>{text.format}</legend>
              <div className="segments">
                {ASPECT_RATIOS.map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    aria-pressed={state.aspectRatio === ratio}
                    onClick={() => patch({ aspectRatio: ratio })}
                  >
                    <i style={{ aspectRatio: ratioOf(ratio), [ratioOf(ratio) >= 1 ? "width" : "height"]: "13px" }} />
                    {ratio}
                  </button>
                ))}
              </div>
            </fieldset>
            {!free && (
              <label className="field">
                <span>
                  {text.wish} <small>{text.optional}</small>
                </span>
                {textField}
              </label>
            )}
          </div>
        </div>
      </main>
      <Actions error={message} hint={cost(1)}>
        <Button
          tone="primary"
          busy={wizard.submitting}
          disabled={upload !== null || (free && !state.text.trim())}
          onClick={() => void wizard.propose()}
        >
          {text.createProposal}
        </Button>
      </Actions>
    </>
  );
}
