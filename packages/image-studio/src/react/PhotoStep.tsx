import type { CSSProperties } from "react";
import { OWN_LOOK, ratioOf } from "../contract/index.js";
import { useSlot, useStudio, useStudioComponents } from "./context.js";
import { useSettled } from "./motion.js";
import { FileButton, useDrop, useFileInput, usePaste } from "./ui.js";

export function PhotoStep() {
  const slot = useSlot();
  const studio = useStudio();
  const { Actions, Button, DropZone, FormatPicker, Heading, LookPicker, Status, Suggestions, TextField } = useStudioComponents();
  const { text, state, update, upload, config, features } = studio;
  const choosePhoto = (file: File) => void studio.choosePhoto(file);
  const { over, ...dropHandlers } = useDrop(choosePhoto);
  // Wer sich für eine Beschreibung entschieden hat, ist nicht mehr bei der Fotoauswahl
  usePaste(choosePhoto, !state.withoutPhoto || upload !== null);
  const error = studio.error ? text.errors[studio.error] : undefined;
  // Nach dem Hochladen bleibt die lokale Vorschau stehen, bis die vom Server geladen ist
  const photo = upload?.previewUrl ?? (state.photoAssetId && studio.previewUrl(state.photoAssetId, 1200));
  const source = useSettled(photo, upload ? undefined : photo) ?? photo;
  const percent = Math.round((upload?.progress ?? 0) * 100);

  if (!state.photoAssetId && !upload && !state.withoutPhoto) {
    return (
      <div {...slot("body")}>
        <Heading title={text.photoTitle} lead={text.photoLead} />
        <DropZone onFile={choosePhoto} error={error} />
        {features.withoutPhoto && (
          <Button tone="quiet" {...slot("without-photo")} onClick={() => update({ withoutPhoto: true })}>
            {text.withoutPhoto}
          </Button>
        )}
      </div>
    );
  }

  const free = !state.photoAssetId && !upload;
  const textField = (
    <TextField
      rows={free ? 4 : 2}
      maxLength={config!.limits.maxTextLength}
      value={state.text}
      placeholder={free ? text.describePlaceholder : text.wishPlaceholder}
      label={free ? text.describeTitle : text.wish}
      onChange={(value) => update({ text: value })}
    />
  );

  return (
    <>
      <div {...slot("body")}>
        <Heading title={free ? text.describeTitle : text.readyTitle} lead={free ? text.describeLead : text.readyLead} />
        <div {...slot("setup")} {...dropHandlers}>
          {free ? (
            <div {...slot("describe")}>
              {textField}
              <Button tone="quiet" onClick={() => update({ withoutPhoto: false, text: "" })}>
                {text.withPhoto}
              </Button>
            </div>
          ) : (
            <figure {...slot("source", over && "source-active")}>
              <img {...slot("source-image")} src={source} alt={text.original} />
              {upload && (
                <span {...slot("source-progress")}>
                  <span {...slot("source-progress-bar")} style={{ scale: `${upload.progress} 1` }} />
                </span>
              )}
              <figcaption {...slot("source-caption")}>
                {upload ? (
                  <>
                    <Status>{text.uploading}</Status>
                    <span {...slot("source-percent")} aria-hidden="true">
                      {percent} %
                    </span>
                  </>
                ) : (
                  <FileButton onFile={choosePhoto}>{text.changePhoto}</FileButton>
                )}
              </figcaption>
            </figure>
          )}
          <div {...slot("choices")}>
            <LookPicker />
            <FormatPicker />
            {!free && features.wish && (
              <div {...slot("field")}>
                <label>
                  <span {...slot("field-label")}>
                    {text.wish} <small {...slot("field-hint")}>{text.optional}</small>
                  </span>
                  {textField}
                </label>
                {studio.findingWishes ? (
                  <div {...slot("suggestions")} aria-hidden="true">
                    <span {...slot("suggestion", "suggestion-pending")} />
                    <span {...slot("suggestion", "suggestion-pending")} />
                  </div>
                ) : (
                  <Suggestions adding items={studio.wishIdeas} onPick={studio.addWish} />
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      <Actions error={error} hint={studio.cost(1)}>
        <Button
          tone="primary"
          busy={studio.submitting}
          // Gibt es hier schon Bilder, bekommt das neue Foto nach dem Hochladen einen eigenen Durchlauf
          disabled={(upload !== null && state.versions.length > 0) || (free && !state.text.trim())}
          onClick={() => void studio.propose()}
        >
          {text.createProposal}
        </Button>
      </Actions>
    </>
  );
}

export function LookPicker() {
  const slot = useSlot();
  const { text, locale, config, features, state, update, lookUrl, backgroundUpload, chooseBackground } = useStudio();
  const { Photo } = useStudioComponents();
  if (config!.looks.length < 2 && !features.ownBackground) return null;
  return (
    <fieldset {...slot("field")}>
      <legend {...slot("field-label")}>{text.look}</legend>
      <div {...slot("looks")}>
        {config!.looks.map((look) => {
          const selected = state.lookId === look.id;
          return (
            <button
              key={look.id}
              {...slot("look", selected && "look-selected")}
              type="button"
              aria-pressed={selected}
              onClick={() => update({ lookId: look.id })}
            >
              <span {...slot("look-frame")}>
                <Photo {...slot("look-image")} src={lookUrl(look.id)} alt="" />
              </span>
              {text.looks[look.id] ?? look.label[locale]}
            </button>
          );
        })}
        {features.ownBackground && <OwnLook />}
      </div>
      {state.lookId === OWN_LOOK && (
        <div {...slot("look-note")}>
          <span>{text.ownBackgroundHint}</span>
          {!backgroundUpload && (
            <FileButton tone="quiet" onFile={(file) => void chooseBackground(file)}>
              {text.changeBackground}
            </FileButton>
          )}
        </div>
      )}
    </fieldset>
  );
}

/** Der eigene Hintergrund. Beim ersten Mal öffnet sich die Dateiauswahl, danach ist er eine Stimmung wie jede andere. */
function OwnLook() {
  const slot = useSlot();
  const { text, state, update, lookUrl, backgroundUpload, chooseBackground } = useStudio();
  const { Icon, Photo } = useStudioComponents();
  const choose = (file: File) => void chooseBackground(file);
  const { open, input } = useFileInput(choose);
  const { over, ...dropHandlers } = useDrop(choose);
  const exists = backgroundUpload !== null || state.backgroundAssetId !== undefined;
  const selected = state.lookId === OWN_LOOK;
  return (
    <>
      <button
        {...slot("look", "look-own", selected && "look-selected")}
        type="button"
        aria-label={text.ownBackgroundLabel}
        title={text.ownBackgroundLabel}
        aria-pressed={exists ? selected : undefined}
        aria-busy={backgroundUpload !== null || undefined}
        onClick={() => (exists ? update({ lookId: OWN_LOOK }) : open())}
        {...dropHandlers}
      >
        <span {...slot("look-frame")}>
          {exists ? (
            <Photo {...slot("look-image")} src={lookUrl(OWN_LOOK)} alt="" />
          ) : (
            <span {...slot("look-empty", over && "look-empty-active")}>
              <Icon name="plus" />
            </span>
          )}
          {backgroundUpload && (
            <span {...slot("look-progress")}>
              <span {...slot("look-progress-bar")} style={{ scale: `${backgroundUpload.progress} 1` }} />
            </span>
          )}
        </span>
        {text.ownBackground}
      </button>
      {input}
    </>
  );
}

export function FormatPicker() {
  const slot = useSlot();
  const { text, aspectRatios, state, update } = useStudio();
  if (aspectRatios.length < 2) return null;
  return (
    <fieldset {...slot("field")}>
      <legend {...slot("field-label")}>{text.format}</legend>
      <div
        {...slot("formats")}
        style={{ "--_count": aspectRatios.length, "--_index": aspectRatios.indexOf(state.aspectRatio) } as CSSProperties}
      >
        <i {...slot("format-thumb")} />
        {aspectRatios.map((ratio) => {
          const selected = state.aspectRatio === ratio;
          const shape: CSSProperties = { aspectRatio: ratioOf(ratio), [ratioOf(ratio) >= 1 ? "width" : "height"]: "13px" };
          return (
            <button
              key={ratio}
              {...slot("format", selected && "format-selected")}
              type="button"
              aria-pressed={selected}
              onClick={() => update({ aspectRatio: ratio })}
            >
              <i {...slot("format-shape")} style={shape} />
              {ratio}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
