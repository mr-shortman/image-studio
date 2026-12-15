import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  currentVersion,
  statusOf,
  type Locale,
  type Session,
  type SessionState,
  type StudioConfig,
} from "../contract/index.js";
import type { Api } from "./api.js";
import type { SessionList, SessionStore } from "./session-store.js";
import type { Strings } from "./strings.js";
import { Button, Icon } from "./ui.js";

type Props = {
  api: Api;
  config: StudioConfig;
  store: SessionStore;
  list: SessionList;
  text: Strings;
  locale: Locale;
  /** Nach jeder Auswahl, damit sich die Schublade auf schmalen Seiten schließt. */
  onNavigate?: () => void;
};

/**
 * Alle Durchläufe: oben, was auf den Nutzer wartet. Was gerade entsteht und was archiviert ist, liegt
 * eingeklappt im Fuß. Fertige Bilder bringen ihren Durchlauf von selbst wieder nach oben.
 */
export function Sidebar(props: Props) {
  const { store, list, text, config, onNavigate } = props;
  const groups = { waiting: [] as Session[], working: [] as Session[], archived: [] as Session[] };
  for (const session of list.sessions) {
    const group = session.archivedAt !== null ? "archived" : statusOf(session.state) === "working" ? "working" : "waiting";
    groups[group].push(session);
  }
  const rows = (sessions: Session[]) => (
    <ul className="runs">
      {sessions.map((session) => (
        <Row key={session.id} {...props} session={session} />
      ))}
    </ul>
  );

  return (
    <nav className="sidebar" aria-label={text.runs}>
      <Button
        className="new-run"
        onClick={() => {
          store.create();
          onNavigate?.();
        }}
      >
        <Icon name="plus" />
        {text.newRun}
      </Button>
      <div className="run-list">
        {groups.waiting.length > 0 ? rows(groups.waiting) : <p className="note">{text.noRuns}</p>}
        {list.moreActive && <MoreButton text={text} load={() => store.loadMore(false)} />}
      </div>
      <footer className="run-footer">
        {groups.working.length > 0 && (
          <Section
            label={text.workingRuns}
            count={groups.working.length}
            mark={<span className="spinner" />}
            current={groups.working.some((session) => session.id === list.openId)}
          >
            {rows(groups.working)}
          </Section>
        )}
        <Section
          label={text.archive}
          current={groups.archived.some((session) => session.id === list.openId)}
          onOpen={() => {
            // Scheitert das Laden, bleibt der Button zum Nachladen stehen
            if (!list.archiveLoaded) void store.loadMore(true).catch(() => {});
          }}
        >
          {rows(groups.archived)}
          {list.archiveLoaded && groups.archived.length === 0 && <p className="note">{text.archiveEmpty}</p>}
          {(list.moreArchived || !list.archiveLoaded) && <MoreButton text={text} load={() => store.loadMore(true)} />}
        </Section>
        <p className="note" role="status">
          {list.unsaved ? (
            <span className="error">{text.unsaved}</span>
          ) : (
            config.sessions.storage === "browser" && text.onlyHere
          )}
        </p>
      </footer>
    </nav>
  );
}

function Section(props: {
  label: string;
  count?: number;
  mark?: ReactNode;
  /** Der offene Durchlauf steckt in diesem Abschnitt. */
  current: boolean;
  onOpen?: () => void;
  children: ReactNode;
}) {
  return (
    // Gleicher Name: Es ist immer nur ein Abschnitt offen, sonst bleibt der Liste darüber kein Platz
    <details className="section" name="runs" onToggle={(event) => event.currentTarget.open && props.onOpen?.()}>
      <summary data-current={props.current}>
        <Icon name="chevron" />
        {props.label}
        {props.count !== undefined && <small>{props.count}</small>}
        {props.mark}
      </summary>
      <div className="section-body">{props.children}</div>
    </details>
  );
}

function MoreButton({ text, load }: { text: Strings; load: () => Promise<void> }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  return (
    <Button
      tone="quiet"
      className="more"
      busy={state === "busy"}
      onClick={() => {
        setState("busy");
        load().then(
          () => setState("idle"),
          () => setState("failed"),
        );
      }}
    >
      {state === "failed" ? text.retry : text.showOlder}
    </Button>
  );
}

function Row({ session, api, store, list, text, locale, onNavigate }: Props & { session: Session }) {
  const { id, state } = session;
  const status = statusOf(state);
  const title = titleOf(session, locale);
  const image = imageOf(state);
  const archived = session.archivedAt !== null;
  const fresh = list.fresh.has(id);
  const archiveLabel = archived ? text.unarchiveRun : text.archiveRun;
  return (
    <li className="run" data-current={id === list.openId}>
      <button
        type="button"
        className="run-open"
        aria-current={id === list.openId || undefined}
        onClick={() => {
          store.open(id);
          onNavigate?.();
        }}
      >
        <span className="thumb">
          <Icon name="photo" />
          {/* Fehlt die Datei inzwischen, bleibt das Symbol darunter sichtbar */}
          {image && (
            <img key={image} src={api.previewUrl(image, 480)} alt="" loading="lazy" onError={(event) => event.currentTarget.remove()} />
          )}
        </span>
        <span className="run-text">
          <span title={title}>{title}</span>
          <small data-status={fresh ? "fresh" : status}>
            {fresh && <i role="img" aria-label={text.fresh} />}
            {text.status[status]}
          </small>
        </span>
      </button>
      {status !== "working" && (
        <button
          type="button"
          className="run-archive"
          aria-label={`${archiveLabel}: ${title}`}
          title={archiveLabel}
          onClick={() => store.archive(id, !archived)}
        >
          <Icon name={archived ? "restore" : "archive"} />
        </button>
      )}
    </li>
  );
}

/** Die Beschreibung. Durchläufe mit Foto erkennt man am Bild, sie heißen nach ihrem Beginn. */
const titleOf = ({ state, createdAt }: Session, locale: Locale) =>
  (state.photoAssetId ? "" : state.text.trim()) ||
  new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(createdAt);

/** Das freigegebene oder neueste Bild, sonst das Foto. */
function imageOf(state: SessionState): string | undefined {
  const approved = state.versions.find((shot) => shot.id === state.approvedId);
  const newest = state.versions.findLast((shot) => shot.variant?.result);
  return (approved ?? currentVersion(state))?.variant?.result?.assetId ?? newest?.variant?.result?.assetId ?? state.photoAssetId;
}

/** Auf schmalen Seiten liegt die Seitenleiste in einer Schublade. */
export function SidebarDrawer({ onClose, ...props }: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const close = () => dialog.current?.close();
  return (
    <dialog
      ref={dialog}
      className="drawer"
      aria-label={props.text.runs}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && close()}
    >
      <Button tone="quiet" className="drawer-close" onClick={close}>
        <Icon name="close" />
        {props.text.close}
      </Button>
      <Sidebar {...props} onNavigate={close} />
    </dialog>
  );
}
