import { useEffect, useId, useState, type CSSProperties } from "react";
import { baseOf, isRunning, ratioOf, type Shot } from "../contract/index.js";
import { useSlot, useStudio, useStudioComponents } from "./context.js";
import { preload, useSettled } from "./motion.js";

const TIP_MS = 6500;
/** Länger als jedes Aufblenden in styles.ts. */
const REVEAL_MS = 1000;
/** Ab hier stimmt die angekündigte Dauer nicht mehr. */
const LONG_WAIT_MS = 40_000;

/** Die gezeigte Version. Eine fertige löst die vorige erst ab, wenn ihr Bild geladen ist. */
function useShownVersion(): Shot | undefined {
  const { current, previewUrl } = useStudio();
  const result = current?.variant?.result;
  return useSettled(current, result && previewUrl(result.assetId, 1200));
}

export function ProposalStep() {
  const slot = useSlot();
  const studio = useStudio();
  const { Actions, Button, Heading, RefineForm, Stage, Versions, Waiting } = useStudioComponents();
  const { text, submitting, finishing, config, features } = studio;
  const current = useShownVersion();
  if (!current) return null;

  const running = isRunning(current);
  const result = current.variant?.result;
  const heading = running
    ? {
        title: current.baseAssetId ? text.changingTitle : text.creatingTitle,
        lead: current.variant?.previewAssetId ? text.checkingLead : text.creatingLead,
      }
    : result
      ? { title: text.proposalTitle, lead: text.proposalLead }
      : { title: text.failedTitle, lead: text.errors[current.variant?.error ?? "internal"] };

  return (
    <>
      <div {...slot("body")}>
        <Heading {...heading} />
        <div {...slot("editor")}>
          <Stage />
          <div {...slot("side-frame")}>
            {/* Während ein Bild entsteht, behält die Spalte unsichtbar ihren Platz, damit nichts springt */}
            <div {...slot("side", !result && "side-idle", running && "side-hidden")} inert={!result}>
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
            {running && <Waiting key={current.id} />}
          </div>
        </div>
      </div>
      <Actions
        error={studio.error ? text.errors[studio.error] : undefined}
        hint={config!.demo ? text.demo : !result && !running ? studio.cost(1) : undefined}
        start={
          <Button tone="quiet" disabled={running && submitting} onClick={() => studio.goTo(1)}>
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

/** fresh: gerade fertig geworden. Bleibt am Bild, sonst blendete es ein zweites Mal auf. */
type Layer = { key: number; scene: Scene; fresh: boolean };
/** checking: Das Bild ist schon da, wird aber noch geprüft oder korrigiert. */
type Scene = { src: string; alt: string; kind: "waiting" | "checking" | "failed" | "result" | "photo" };

/** Das Bild der gezeigten Version, umschaltbar auf das eigene Foto. Jedes neue Bild blendet über dem vorigen auf. */
export function Stage() {
  const slot = useSlot();
  const studio = useStudio();
  const { Photo, Status } = useStudioComponents();
  const { text, state, upload, backgroundUpload, previewUrl } = studio;
  const { photoAssetId } = state;
  const version = useShownVersion();
  const result = version?.variant?.result;
  const base = version && baseOf(state, version);
  /** Die Version, bei der gerade das eigene Foto zu sehen ist. Eine andere beginnt wieder mit dem Ergebnis. */
  const [comparedId, setComparedId] = useState<string | null>(null);
  const comparing = result !== undefined && photoAssetId !== undefined && comparedId === version?.id;

  // Der Vergleich ist die häufigste Aktion hier, das Foto soll dann schon da sein
  const photoUrl = photoAssetId && previewUrl(photoAssetId, 1200);
  const finished = result !== undefined;
  useEffect(() => {
    if (finished && photoUrl) void preload(photoUrl);
  }, [finished, photoUrl]);

  const target = ((): Scene | undefined => {
    if (!version) return undefined;
    if (comparing) return { src: photoUrl!, alt: text.original, kind: "photo" };
    if (result) return { src: previewUrl(result.assetId, 1200), alt: version.text || text.approved, kind: "result" };
    const running = isRunning(version);
    const early = running && version.variant?.previewAssetId;
    if (early) return { src: previewUrl(early, 1200), alt: "", kind: "checking" };
    // Die leere Kulisse oder das geänderte Bild steht schon da, das neue blendet darüber auf
    const src = base ? previewUrl(base.assetId, 1200) : studio.lookUrl(state.lookId!);
    return { src, alt: "", kind: running ? "waiting" : "failed" };
  })();
  const scene = useSettled(target, target?.kind === "photo" || target?.kind === "checking" ? target.src : undefined);
  const layers = useLayers(scene);
  if (!scene || !version) return null;

  const thumb = upload?.previewUrl ?? (photoAssetId && previewUrl(photoAssetId, 480));
  const waiting = scene.kind === "waiting";
  const checking = scene.kind === "checking";
  // Jede Version zeigt ihr eigenes Format, auch wenn in Schritt 1 inzwischen ein anderes gewählt ist
  const ratio = ratioOf((result ?? base)?.recipe.aspectRatio ?? state.aspectRatio);
  return (
    <div {...slot("stage", waiting && "working", checking && "stage-checking")} style={{ "--_ratio": ratio } as CSSProperties}>
      {layers.map(({ key, fresh, scene: { src, alt, kind } }, i) => {
        const top = i === layers.length - 1;
        return (
          <Photo
            key={key}
            {...slot(
              "stage-image",
              kind === "photo" && "stage-image-contained",
              (kind === "waiting" || kind === "failed") && "waiting",
              kind === "failed" && "waiting-still",
              fresh && "revealed",
            )}
            src={src}
            alt={top ? alt : ""}
          />
        );
      })}
      {thumb &&
        (result ? (
          <button
            {...slot("compare")}
            type="button"
            aria-pressed={comparing}
            aria-label={comparing ? text.showResult : text.showPhoto}
            onClick={() => setComparedId(comparing ? null : version.id)}
          >
            <img {...slot("compare-image")} src={comparing ? previewUrl(result.assetId, 480) : thumb} alt="" />
            <span {...slot("compare-label")}>{comparing ? text.showResult : text.original}</span>
          </button>
        ) : (
          <span {...slot("compare", "compare-idle")}>
            <img {...slot("compare-image")} src={thumb} alt="" />
            <span {...slot("compare-label")}>{text.original}</span>
          </span>
        ))}
      {(waiting || checking) && <Status>{upload || backgroundUpload ? text.uploading : text.working[version.variant?.step ?? "generating"]}</Status>}
    </div>
  );
}

/** Das gezeigte Bild und darunter das vorige, damit beim Wechsel nie die leere Fläche durchscheint. */
function useLayers(scene: Scene | undefined): Layer[] {
  const [layers, setLayers] = useState<Layer[]>(scene ? [{ key: 0, scene, fresh: false }] : []);
  const top = layers.at(-1);
  // Ist das obere aufgeblendet, wird das untere nicht mehr gebraucht
  useEffect(() => {
    if (layers.length < 2) return;
    const timer = setTimeout(() => setLayers((all) => all.slice(-1)), REVEAL_MS);
    return () => clearTimeout(timer);
  }, [top?.key]);
  if (!scene) return layers;
  if (top?.scene.src !== scene.src) {
    const fresh = (scene.kind === "result" || scene.kind === "checking") && top?.scene.kind === "waiting";
    const next = [...(top ? [top] : []), { key: (top?.key ?? 0) + 1, scene, fresh }];
    setLayers(next);
    return next;
  }
  if (top.scene.kind !== scene.kind || top.scene.alt !== scene.alt) {
    setLayers([...layers.slice(0, -1), { ...top, scene }]);
  }
  return layers;
}

/** Füllt die Wartezeit: was gerade geändert wird, was danach geht und ein Weg, sofort weiterzuarbeiten. */
export function Waiting() {
  const slot = useSlot();
  const studio = useStudio();
  const { text, current, sidebar, submitting } = studio;
  const { Button, Icon } = useStudioComponents();
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - started), TIP_MS);
    return () => clearInterval(timer);
  }, []);
  if (!current) return null;
  const tips = text.waitingTips;
  const tip = elapsed >= LONG_WAIT_MS ? text.waitingLong : tips[Math.floor(elapsed / TIP_MS) % tips.length];
  const wish = current.baseAssetId && current.text;
  return (
    <div {...slot("wait")}>
      {wish && (
        <p {...slot("wait-wish")}>
          <small {...slot("wait-wish-label")}>{text.waitingWish}</small>
          {wish}
        </p>
      )}
      {tip && (
        <p key={tip} {...slot("wait-tip")}>
          {tip}
        </p>
      )}
      {sidebar && (
        <Button {...slot("wait-next")} disabled={submitting} onClick={studio.reset}>
          <Icon name="plus" />
          {text.startNext}
        </Button>
      )}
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
            onPointerEnter={() => void preload(previewUrl(shot.variant!.result!.assetId, 1200))}
            onClick={() => showVersion(shot.id)}
          >
            <img {...slot("version-image")} src={previewUrl(shot.variant!.result!.assetId, 160)} alt="" />
          </button>
        ))}
      </div>
    </div>
  );
}
