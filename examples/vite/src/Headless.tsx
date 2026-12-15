import { useImageStudio } from "@kalendium/image-studio/react";
import type { ExampleProps } from "./main";

/** Nur die Logik des Studios, jede Zeile Oberfläche gehört der App. */
export function Headless({ onSelect }: ExampleProps) {
  const studio = useImageStudio({ endpoint: "/api/image-studio", product: { id: "eigen" }, onSelect });
  const { config, state, current, text } = studio;
  if (studio.loadError) return <p role="alert">{text.errors[studio.loadError]}</p>;
  if (!config) return <p>Lädt …</p>;

  const result = current?.variant?.result;
  const running = studio.submitting || current?.variant?.status === "running";
  const error = studio.error ?? current?.variant?.error;
  return (
    <section className="chat">
      {state.photoAssetId && <img src={studio.previewUrl(state.photoAssetId, 480)} alt={text.original} />}
      {state.versions.map(({ id, variant }) =>
        variant?.result ? <img key={id} src={studio.previewUrl(variant.result.assetId, 480)} alt="" /> : null,
      )}
      {running && <p role="status">{text.working[current?.variant?.step ?? "generating"]} …</p>}
      {error && <p role="alert">{text.errors[error]}</p>}

      <label>
        Foto{" "}
        <input
          type="file"
          accept="image/*"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void studio.choosePhoto(file);
          }}
        />
      </label>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const wish = String(new FormData(form).get("wish")).trim();
          void (result ? studio.refine(wish) : studio.propose()).then((accepted) => accepted && form.reset());
        }}
      >
        <input
          name="wish"
          aria-label={text.wish}
          placeholder={result ? text.refineExample : text.wishPlaceholder}
          required={Boolean(result)}
          onChange={(event) => !result && studio.update({ text: event.target.value })}
        />
        <button disabled={running || !state.photoAssetId}>{result ? text.refine : text.createProposal}</button>
      </form>
      {result && (
        <button disabled={running || studio.finishing} onClick={() => void studio.finish([result])}>
          {studio.finished ? text.doneTitle(studio.finished) : text.takeOver(1)}
        </button>
      )}
    </section>
  );
}
