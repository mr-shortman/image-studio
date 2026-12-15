import type { ReactNode } from "react";
import { useSlot, useStudio, useStudioComponents } from "./context.js";

export function Wizard() {
  const { config, loadError, finished, state } = useStudio();
  const { Layout, Loading, LoadError, Done, PhotoStep, ProposalStep, VariantsStep } = useStudioComponents();

  if (loadError) return <LoadError />;
  if (!config) return <Loading />;
  if (finished > 0) return <Done />;
  return (
    <Layout>
      {state.step === 1 && <PhotoStep />}
      {state.step === 2 && <ProposalStep />}
      {state.step === 3 && <VariantsStep />}
    </Layout>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { steps, goTo } = useStudio();
  const { Stepper } = useStudioComponents();
  return (
    <>
      <Stepper steps={steps} onStep={goTo} />
      {children}
    </>
  );
}

export function Loading() {
  return <div {...useSlot()("message")} aria-busy="true" />;
}

export function LoadError() {
  const slot = useSlot();
  const { text, loadError, reload } = useStudio();
  const { Button } = useStudioComponents();
  return (
    <div {...slot("message")} role="alert">
      <p {...slot("message-text")}>
        {text.loadError} {loadError && text.errors[loadError]}
      </p>
      <Button onClick={reload}>{text.retry}</Button>
    </div>
  );
}

export function Done() {
  const slot = useSlot();
  const { text, finished, backToImages, reset } = useStudio();
  const { Button, Heading, Icon } = useStudioComponents();
  return (
    <div {...slot("message")}>
      <span {...slot("message-badge")}>
        <Icon name="check" />
      </span>
      <Heading title={text.doneTitle(finished)} lead={text.doneLead} />
      <div {...slot("message-actions")}>
        <Button tone="quiet" onClick={backToImages}>
          {text.backToImages}
        </Button>
        <Button tone="primary" onClick={reset}>
          {text.startOver}
        </Button>
      </div>
    </div>
  );
}
