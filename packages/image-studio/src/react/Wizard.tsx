import { useState, type ReactNode } from "react";
import type { ImageStudioProps } from "./ImageStudio.js";
import type { StudioResult } from "../contract/index.js";
import type { StudioErrorCode } from "./api.js";
import { PhotoStep } from "./PhotoStep.js";
import { ProposalStep } from "./ProposalStep.js";
import type { Strings } from "./strings.js";
import { Button, Heading, Icon } from "./ui.js";
import { useWizard, type Step, type Wizard as WizardApi } from "./useWizard.js";
import { VariantsStep } from "./VariantsStep.js";

type Props = Omit<ImageStudioProps, "className" | "style"> & { text: Strings };

export type StepProps = {
  wizard: WizardApi;
  text: Strings;
  locale: "de" | "en";
  /** Formatierte Kosten für n Bilder oder nichts, wenn der Host sie nicht zeigt. */
  cost: (images: number) => string | undefined;
  finish: (results: StudioResult[]) => Promise<void>;
  finishing: boolean;
};

export function Wizard({ text, locale = "de", onSelect, ...props }: Props) {
  const wizard = useWizard({
    endpoint: props.endpoint,
    locale,
    productId: props.product?.id,
    defaultLook: props.defaultLook,
    ideas: text.variantIdeas,
    onError: props.onError,
  });
  const { config, loadError, state, patch } = wizard;
  const [finishing, setFinishing] = useState(false);
  const [finished, setFinished] = useState(0);

  if (loadError) {
    return (
      <div className="studio center" role="alert">
        <p>
          {text.loadError} {text.errors[loadError]}
        </p>
        <Button onClick={wizard.reload}>{text.retry}</Button>
      </div>
    );
  }
  if (!config) return <div className="studio" aria-busy="true" />;

  if (finished > 0) {
    return (
      <div className="studio center">
        <span className="badge">
          <Icon name="check" />
        </span>
        <Heading title={text.doneTitle(finished)} lead={text.doneLead} />
        <div className="row">
          <Button tone="quiet" onClick={() => setFinished(0)}>
            {text.backToImages}
          </Button>
          <Button
            tone="primary"
            onClick={() => {
              wizard.reset();
              setFinished(0);
            }}
          >
            {text.startOver}
          </Button>
        </div>
      </div>
    );
  }

  const step: StepProps = {
    wizard,
    text,
    locale,
    finishing,
    cost: (images) =>
      config.costPerImageUsd === undefined || images === 0
        ? undefined
        : text.cost(
            new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
              config.costPerImageUsd * images,
            ),
          ),
    finish: async (results) => {
      setFinishing(true);
      try {
        await onSelect(results.map((result) => ({ ...result, url: wizard.api.absolute(result.url) })));
        setFinished(results.length);
      } catch {
        // Der Host meldet seinen Fehler selbst. Die Auswahl bleibt stehen.
      } finally {
        setFinishing(false);
      }
    },
  };
  const reachable = (target: Step) =>
    target === 1 || (target === 2 && state.versions.length > 0) || (target === 3 && wizard.approved !== undefined);

  return (
    <div className="studio">
      <nav aria-label={text.progress}>
        <ol className="stepper">
          {text.steps.map((label, i) => {
            const target = (i + 1) as Step;
            return (
              <li key={label} data-state={target === state.step ? "current" : target < state.step ? "done" : "open"}>
                <button
                  type="button"
                  disabled={!reachable(target)}
                  aria-current={target === state.step ? "step" : undefined}
                  onClick={() => {
                    wizard.clearError();
                    patch({ step: target });
                  }}
                >
                  <span className="dot">{target < state.step ? <Icon name="check" /> : target}</span>
                  {label}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      {state.step === 1 && <PhotoStep {...step} />}
      {state.step === 2 && <ProposalStep {...step} />}
      {state.step === 3 && <VariantsStep {...step} />}
    </div>
  );
}

/** Feste Leiste: links zurück, rechts genau eine Hauptaktion. */
export function Actions(props: { error?: string; hint?: string; start?: ReactNode; children: ReactNode }) {
  return (
    <footer className="actions">
      {props.start}
      <span className="spacer">
        {props.error ? (
          <span className="error" role="alert">
            {props.error}
          </span>
        ) : (
          props.hint
        )}
      </span>
      {props.children}
    </footer>
  );
}
