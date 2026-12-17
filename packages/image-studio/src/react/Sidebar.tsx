import { useRef, useState, type ReactNode } from "react";
import { currentVersion, statusOf, type Locale, type Session, type SessionState } from "../contract/index.js";
import { useSlot, useStudio, useStudioComponents } from "./context.js";
import { useGlide } from "./motion.js";

export type SidebarProps = {
  /** Nach jeder Auswahl, damit sich die Schublade auf schmalen Seiten schließt. */
  onNavigate?: () => void;
};

/** So viele Durchläufe in Arbeit sind auch eingeklappt zu sehen. */
const WORKING_PREVIEW = 2;

/**
 * Alle Durchläufe: oben, was auf den Nutzer wartet. Was gerade entsteht und was archiviert ist, liegt
 * eingeklappt im Fuß, die neuesten in Arbeit bleiben sichtbar. Fertige Bilder bringen ihren Durchlauf von
 * selbst wieder nach oben.
 */
export function Sidebar({ onNavigate }: SidebarProps) {
  const slot = useSlot();
  const { text, config, sessions: list, reset, loadMoreSessions } = useStudio();
  const { Button, Icon } = useStudioComponents();
  // Es ist immer nur ein Abschnitt offen, sonst bleibt der Liste darüber kein Platz
  const [open, setOpen] = useState<"working" | "archive" | null>(null);
  if (!list) return null;

  const groups = { waiting: [] as Session[], working: [] as Session[], archived: [] as Session[] };
  for (const session of list.sessions) {
    const group = session.archivedAt !== null ? "archived" : statusOf(session.state) === "working" ? "working" : "waiting";
    groups[group].push(session);
  }
  const rows = (sessions: Session[]) => <Rows sessions={sessions} onNavigate={onNavigate} />;
  const hasOpen = (sessions: Session[]) => sessions.some((session) => session.id === list.openId);
  const archiveOpen = open === "archive";
  const working = open === "working" ? groups.working : groups.working.slice(0, WORKING_PREVIEW);

  return (
    <nav {...slot("runs")} aria-label={text.runs}>
      <Button
        {...slot("run-new")}
        onClick={() => {
          reset();
          onNavigate?.();
        }}
      >
        <Icon name="plus" />
        {text.newRun}
      </Button>
      <div {...slot("run-list")}>
        {groups.waiting.length > 0 ? rows(groups.waiting) : <p {...slot("run-note")}>{text.noRuns}</p>}
        {list.moreActive && <MoreButton archived={false} />}
      </div>
      <div {...slot("run-footer")}>
        {groups.working.length > 0 && (
          <Section
            label={text.workingRuns}
            count={groups.working.length}
            mark={<span {...slot("spinner")} />}
            open={open === "working"}
            current={hasOpen(groups.working) && !hasOpen(working)}
            onToggle={
              groups.working.length > WORKING_PREVIEW
                ? () => setOpen(open === "working" ? null : "working")
                : undefined
            }
          >
            {rows(working)}
          </Section>
        )}
        <Section
          label={text.archive}
          open={archiveOpen}
          current={hasOpen(groups.archived) && !archiveOpen}
          onToggle={() => {
            setOpen(archiveOpen ? null : "archive");
            // Scheitert das Laden, bleibt der Button zum Nachladen stehen
            if (!archiveOpen && !list.archiveLoaded) void loadMoreSessions(true).catch(() => {});
          }}
        >
          {archiveOpen && (
            <>
              {rows(groups.archived)}
              {list.archiveLoaded && groups.archived.length === 0 && <p {...slot("run-note")}>{text.archiveEmpty}</p>}
              {(list.moreArchived || !list.archiveLoaded) && <MoreButton archived />}
            </>
          )}
        </Section>
        <p {...slot("run-note")} role="status">
          {list.unsaved ? (
            <span {...slot("error")}>{text.unsaved}</span>
          ) : (
            config?.sessions.storage === "browser" && text.onlyHere
          )}
        </p>
      </div>
    </nav>
  );
}

function Section(props: {
  label: string;
  count?: number;
  mark?: ReactNode;
  open: boolean;
  /** Der offene Durchlauf steckt in diesem Abschnitt, ist aber gerade nicht zu sehen. */
  current: boolean;
  /** Fehlt, wenn schon alles zu sehen ist. */
  onToggle?: () => void;
  /** Was im jetzigen Zustand zu sehen ist, auch eingeklappt. */
  children: ReactNode;
}) {
  const slot = useSlot();
  const { Icon } = useStudioComponents();
  const title = slot("run-section-title", props.current && "run-section-current");
  const label = (
    <>
      {props.label}
      {props.count !== undefined && <small {...slot("run-section-count")}>{props.count}</small>}
      {props.mark}
    </>
  );
  return (
    <div {...slot("run-section")}>
      {props.onToggle ? (
        <button {...title} type="button" aria-expanded={props.open} onClick={props.onToggle}>
          <span {...slot("run-section-icon")}>
            <Icon name="chevron" />
          </span>
          {label}
        </button>
      ) : (
        <div {...title}>{label}</div>
      )}
      {props.children && <div {...slot("run-section-body")}>{props.children}</div>}
    </div>
  );
}

function MoreButton({ archived }: { archived: boolean }) {
  const slot = useSlot();
  const { text, loadMoreSessions } = useStudio();
  const { Button } = useStudioComponents();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  return (
    <Button
      tone="quiet"
      {...slot("run-more")}
      busy={state === "busy"}
      onClick={() => {
        setState("busy");
        loadMoreSessions(archived).then(
          () => setState("idle"),
          () => setState("failed"),
        );
      }}
    >
      {state === "failed" ? text.retry : text.showOlder}
    </Button>
  );
}

function Rows({ sessions, onNavigate }: SidebarProps & { sessions: Session[] }) {
  const slot = useSlot();
  const list = useRef<HTMLUListElement>(null);
  useGlide(list);
  return (
    <ul {...slot("run-items")} ref={list}>
      {sessions.map((session) => (
        <Row key={session.id} session={session} onNavigate={onNavigate} />
      ))}
    </ul>
  );
}

function Row({ session, onNavigate }: SidebarProps & { session: Session }) {
  const slot = useSlot();
  const { text, locale, sessions: list, previewUrl, openSession, archiveSession } = useStudio();
  const { Icon } = useStudioComponents();
  const { id, state } = session;
  const status = statusOf(state);
  const title = titleOf(session, locale);
  const image = imageOf(state);
  const archived = session.archivedAt !== null;
  const current = id === list?.openId;
  const fresh = list?.fresh.has(id);
  const archiveLabel = archived ? text.unarchiveRun : text.archiveRun;
  return (
    <li {...slot("run", current && "run-current")}>
      <button
        {...slot("run-open")}
        type="button"
        aria-current={current || undefined}
        onClick={() => {
          openSession(id);
          onNavigate?.();
        }}
      >
        <span {...slot("run-thumb")}>
          <Icon name="photo" />
          {/* Fehlt die Datei inzwischen, bleibt das Symbol darunter sichtbar */}
          {image && (
            <img
              key={image}
              {...slot("run-image")}
              src={previewUrl(image, 160)}
              alt=""
              loading="lazy"
              onError={(event) => (event.currentTarget.hidden = true)}
            />
          )}
        </span>
        <span {...slot("run-text")}>
          <span {...slot("run-title")} title={title}>
            {title}
          </span>
          <small {...slot("run-status", fresh ? "run-status-fresh" : status === "failed" && "run-status-failed")}>
            {fresh && <i {...slot("run-dot")} role="img" aria-label={text.fresh} />}
            {text.status[status]}
          </small>
        </span>
      </button>
      {status !== "working" && (
        <button
          {...slot("run-archive")}
          type="button"
          aria-label={`${archiveLabel}: ${title}`}
          title={archiveLabel}
          onClick={() => archiveSession(id, !archived)}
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
