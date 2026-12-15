import { useState } from "react";
import type { ImageStudioProps } from "./ImageStudio.js";
import { Sidebar, SidebarDrawer } from "./Sidebar.js";
import type { Strings } from "./strings.js";
import { Button, Icon } from "./ui.js";
import { useSessions } from "./useSessions.js";
import { Wizard } from "./Wizard.js";

type Props = Omit<ImageStudioProps, "className" | "style"> & { text: Strings };

/** Seitenleiste und der geöffnete Durchlauf. */
export function Studio({ text, locale = "de", sidebar = true, onSelect, ...props }: Props) {
  const { api, config, store, list, fail, loadError, reload } = useSessions({
    endpoint: props.endpoint,
    productId: props.product?.id,
    resumeLatest: !sidebar,
    onError: props.onError,
  });
  const [drawer, setDrawer] = useState(false);

  if (loadError) {
    return (
      <div className="studio center" role="alert">
        <p>
          {text.loadError} {text.errors[loadError]}
        </p>
        <Button onClick={reload}>{text.retry}</Button>
      </div>
    );
  }
  const session = list && store?.get(list.openId);
  if (!config || !store || !session) return <div className="studio" aria-busy="true" />;

  const runs = { api, config, store, list, text, locale };
  const waiting = list.sessions.filter(({ archivedAt }) => archivedAt === null).length;
  return (
    <div className="shell">
      <div className="layout">
        {sidebar && <Sidebar {...runs} />}
        <div className="pane">
          {sidebar && (
            <div className="runs-bar">
              <Button tone="quiet" aria-haspopup="dialog" onClick={() => setDrawer(true)}>
                <Icon name="menu" />
                {text.runs}
                {waiting > 0 && <small>{waiting}</small>}
              </Button>
            </div>
          )}
          <Wizard
            key={session.id}
            {...{ api, config, store, fail, text, locale, onSelect }}
            sessionId={session.id}
            saved={session.state}
            defaultLook={props.defaultLook}
          />
        </div>
      </div>
      {drawer && <SidebarDrawer {...runs} onClose={() => setDrawer(false)} />}
    </div>
  );
}
