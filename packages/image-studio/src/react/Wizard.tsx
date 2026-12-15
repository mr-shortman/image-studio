import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useSlot, useStudio, useStudioComponents } from "./context.js";
import { Presence, prefersReducedMotion } from "./motion.js";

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
  if (finished > 0) {
    return (
      <View key="done" place={4}>
        <Done />
      </View>
    );
  }
  return (
    <Layout>
      <View place={state.step}>
        {state.step === 1 && <PhotoStep />}
        {state.step === 2 && <ProposalStep />}
        {state.step === 3 && <VariantsStep />}
      </View>
    </Layout>
  );
}

/**
 * Rahmen um den Inhalt eines Schritts. Beim Wechsel kommt der neue von der Seite, in die es geht, der Anfang rückt ins
 * Bild und die Überschrift bekommt den Fokus. Sonst stünde man auf schmalen Seiten mitten im neuen Schritt.
 */
function View({ place, children }: { place: number; children: ReactNode }) {
  const slot = useSlot();
  const view = useRef<HTMLDivElement>(null);
  const [trail, setTrail] = useState({ place, direction: 0 });
  if (trail.place !== place) setTrail({ place, direction: place > trail.place ? 1 : -1 });
  // Die Bestätigung am Ende hat ihren eigenen Rahmen und ist immer ein Wechsel
  const moved = trail.direction !== 0 || place === 4;
  useEffect(() => {
    const element = view.current;
    if (!moved || !element) return;
    element.querySelector<HTMLElement>("[part~=heading-title]")?.focus({ preventScroll: true });
    const root = element.closest("[part~=root]");
    if (root && root.getBoundingClientRect().top < 0) {
      root.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    }
  }, [place, moved]);
  return (
    <div key={place} ref={view} {...slot("view")} style={{ "--_direction": trail.direction } as CSSProperties}>
      {children}
    </div>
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
      <Presence>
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
      </Presence>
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

/** Umriss des ersten Schritts, damit nach dem Laden nichts springt. Erscheint erst, wenn es spürbar dauert. */
export function Loading() {
  const slot = useSlot();
  const { sidebar } = useStudio();
  const body = (
    <div {...slot("skeleton")} aria-busy="true">
      <span {...slot("skeleton-item", "skeleton-steps")} />
      <span {...slot("skeleton-item", "skeleton-title")} />
      <span {...slot("skeleton-item", "skeleton-block")} />
    </div>
  );
  if (!sidebar) return body;
  return (
    <div {...slot("frame")}>
      <div {...slot("sidebar")}>
        <div {...slot("skeleton", "skeleton-runs")}>
          {[0, 1, 2, 3].map((row) => (
            <span key={row} {...slot("skeleton-item", "skeleton-run")} />
          ))}
        </div>
      </div>
      <div {...slot("pane")}>{body}</div>
    </div>
  );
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
