import { useState, type ReactNode } from "react";
import type { ImageStudioProps } from "./ImageStudio.js";
import type { Step, StudioResult } from "../contract/index.js";
import { PhotoStep } from "./PhotoStep.js";
import { ProposalStep } from "./ProposalStep.js";
import type { Strings } from "./strings.js";
import { Button, Heading, Icon } from "./ui.js";
import { useWizard, type Wizard as WizardApi } from "./useWizard.js";
import { VariantsStep } from "./VariantsStep.js";

export type StepProps = {
  wizard: WizardApi;
  text: Strings;
  locale: "de" | "en";
  /** Formatierte Kosten für n Bilder oder nichts, wenn der Host sie nicht zeigt. */
  cost: (images: number) => string | undefined;
  finish: (results: StudioResult[]) => Promise<void>;
  finishing: boolean;
};

/** Ein Durchlauf vom Foto bis zu den übernommenen Bildern. */
export function Wizard({ text, locale, onSelect, ...options }: Omit<Parameters<typeof useWizard>[0], "ideas"> & {
  text: Strings;
  onSelect: ImageStudioProps["onSelect"];
}) {
  const wizard = useWizard({ ...options, locale, ideas: text.variantIdeas });
  const { config, state, patch } = wizard;
  const [finishing, setFinishing] = useState(false);
  const [finished, setFinished] = useState(0);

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
          <Button tone="primary" onClick={wizard.startOver}>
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
        wizard.markTakenOver();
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
