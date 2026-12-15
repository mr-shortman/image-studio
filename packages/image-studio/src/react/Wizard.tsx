import { useState, type ReactNode } from "react";
import { useSlot, useStudio, useStudioComponents } from "./context.js";

export function Wizard() {
  const { config, loadError, sidebar, sessions } = useStudio();
  const { Loading, LoadError } = useStudioComponents();

  if (loadError) return <LoadError />;
  if (!config) return <Loading />;
  // Jeder Durchlauf beginnt mit frischen Komponenten, offene Dialoge und halbe Eingaben bleiben beim alten
  const run = <Run key={sessions?.openId} />;
  return sidebar ? <WithSidebar>{run}</WithSidebar> : run;
}

/** Der geöffnete Durchlauf. */
function Run() {
  const { finished, state } = useStudio();
  const { Layout, Done, PhotoStep, ProposalStep, VariantsStep } = useStudioComponents();
  if (finished > 0) return <Done />;
  return (
    <Layout>
      {state.step === 1 && <PhotoStep />}
      {state.step === 2 && <ProposalStep />}
      {state.step === 3 && <VariantsStep />}
    </Layout>
  );
}

/** Seitenleiste neben dem Durchlauf, auf schmalen Seiten in einer Schublade. */
function WithSidebar({ children }: { children: ReactNode }) {
  const slot = useSlot();
  const { text, sessions } = useStudio();
  const { Button, Dialog, Icon, Sidebar } = useStudioComponents();
  const [drawer, setDrawer] = useState(false);
  const close = () => setDrawer(false);
  const active = sessions?.sessions.filter(({ archivedAt }) => archivedAt === null).length ?? 0;
  return (
    <>
      <div {...slot("frame")}>
        <div {...slot("sidebar")}>
          <Sidebar />
        </div>
        <div {...slot("pane")}>
          <div {...slot("runs-bar")}>
            <Button tone="quiet" aria-haspopup="dialog" onClick={() => setDrawer(true)}>
              <Icon name="menu" />
              {text.runs}
              {active > 0 && <small {...slot("runs-count")}>{active}</small>}
            </Button>
          </div>
          {children}
        </div>
      </div>
      {drawer && (
        <Dialog label={text.runs} onClose={close}>
          <div {...slot("drawer")}>
            <Button tone="quiet" onClick={close}>
              <Icon name="close" />
              {text.close}
            </Button>
            <Sidebar onNavigate={close} />
          </div>
        </Dialog>
      )}
    </>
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
