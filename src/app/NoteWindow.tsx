/**
 * The window around an open note (series bible, characters, locations, research):
 * title bar, sidebar, the note on one sheet, its History panel, the status bar.
 * An earlier version shows read-only in place of the note, to restore or keep.
 */
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import type { Snapshot, Version } from '../document/store';
import { HistoryPanel } from '../history/HistoryPanel';
import { changesLabel, historyPoints, pointLabel, type HistoryPoint } from '../history/points';
import { SnapshotDialog } from '../history/SnapshotDialog';
import type { NoteChange } from '../notes/convert';
import type { NoteEditorController, NoteSnapshot } from '../notes/controller';
import { NOTE_BLOCKS, noteBlockInfo, type NoteBlock, type NoteBlockType } from '../notes/model';
import { NoteStatic } from '../notes/NoteStatic';
import { NoteView } from '../notes/NoteView';
import type { NoteSession } from '../project/project';
import { ElementToolbar, type PanelId, type ToolbarItem } from '../shell/ElementToolbar';
import { isMac } from '../shell/platform';
import { isShortcut, shortcuts } from '../shell/shortcuts';
import { TitleBar } from '../shell/TitleBar';
import { NoteWorkspace } from '../shell/Workspace';
import { saveStateLabel, SAVE_STATE_HINT, type DocumentHandle, type WindowChrome } from './window';

const NOTE_ITEMS: ToolbarItem[] = NOTE_BLOCKS.map((b) => ({
  id: b.type,
  label: b.label,
  code: b.code,
}));
const NOTE_PANELS: PanelId[] = ['history'];

function latestSnapshot(session: NoteSession): Snapshot | undefined {
  return session.store.snapshots().at(-1);
}

function baselineOf(session: NoteSession): NoteBlock[] {
  const { store } = session;
  return store.readAt(latestSnapshot(session)?.version ?? store.origin()).blocks;
}

export interface NoteWindowProps {
  chrome: WindowChrome;
  session: NoteSession;
  name: string;
  handle: Ref<DocumentHandle>;
  onSaved: (at: number) => void;
}

export function NoteWindow({ chrome, session, name, handle, onSaved }: NoteWindowProps) {
  const store = session.store;
  const historyOpen = chrome.historyOpen;
  const [snapshot, setSnapshot] = useState<NoteSnapshot | null>(null);
  const [lastSaved, setLastSaved] = useState<number | null>(session.lastSaved);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  /** The earlier version shown in place of the note, by point key. */
  const [viewing, setViewing] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ version?: Version; of: string | null } | null>(null);

  const controller = useRef<NoteEditorController | null>(null);
  const focusToolbar = useRef<(() => void) | null>(null);
  const dirty = snapshot?.dirty ?? false;
  const bump = useCallback(() => setTick((t) => t + 1), []);

  const latest = useRef({ viewing, dialog, onSaved });
  useEffect(() => {
    latest.current = { viewing, dialog, onSaved };
  });

  useEffect(
    () =>
      session.listen({
        onSaved: (at) => {
          setLastSaved(at);
          setSaveError(null);
          setNow(Date.now());
          bump();
          latest.current.onSaved(at);
        },
        onError: setSaveError,
      }),
    [bump, session],
  );

  useImperativeHandle(
    handle,
    () => ({
      focusText: () => controller.current?.focus(),
      focusToolbar: () => focusToolbar.current?.(),
    }),
    [],
  );

  const onReady = useCallback(
    (c: NoteEditorController | null) => {
      controller.current = c;
      if (!c) return;
      const { blocks } = store.read();
      c.load(blocks, baselineOf(session));
      // An empty note gets a paragraph to type in; the store must have it too.
      if (!blocks.length) store.replaceBlocks(0, 0, c.blocks);
    },
    [session, store],
  );

  const onChange = useCallback(
    (change: NoteChange) => store.replaceBlocks(change.from, change.to, change.blocks),
    [store],
  );

  const points = useMemo(
    () => (historyOpen ? historyPoints(store) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick marks history changes
    [historyOpen, store, tick],
  );
  const latestSnap = useMemo(
    () => latestSnapshot(session),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick marks history changes
    [session, tick],
  );
  const viewed = viewing ? points.find((p) => p.key === viewing) : undefined;
  const viewedBlocks = useMemo(
    () => (viewed ? store.readAt(viewed.version).blocks : null),
    [store, viewed],
  );

  useEffect(() => {
    if (!historyOpen) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [historyOpen]);

  const backToNote = useCallback(() => {
    setViewing(null);
    requestAnimationFrame(() => controller.current?.focus());
  }, []);

  function select(point: HistoryPoint | 'now') {
    if (point === 'now' || point.key === viewing) return backToNote();
    setViewing(point.key);
  }

  function restore() {
    if (!viewedBlocks) return;
    controller.current?.replaceContent(viewedBlocks);
    backToNote();
  }

  const saveSnapshot = useCallback(
    (snapshotName: string, draft: boolean, version?: Version) => {
      const c = controller.current;
      const made = store.createSnapshot(snapshotName, { draft, version });
      if (c) c.setBaseline(version ? store.readAt(made.version).blocks : undefined);
      setDialog(null);
      bump();
      // Back to the note once the dialog has closed (until then the page is inert).
      if (!latest.current.viewing) requestAnimationFrame(() => c?.focus());
    },
    [bump, store],
  );

  // Escape goes back from an earlier version; Cmd/Ctrl+Alt+S saves a snapshot.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && latest.current.viewing && !latest.current.dialog) {
        event.preventDefault();
        backToNote();
        return;
      }
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (mod && event.altKey && event.code === 'KeyS' && !event.shiftKey) {
        event.preventDefault();
        setDialog({ of: null });
      } else if (
        isShortcut(event, shortcuts.history) &&
        !document.querySelector('dialog[open], .menu')
      ) {
        event.preventDefault();
        toggle.current('history');
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [backToNote]);

  const toggle = useRef(togglePanel);
  useEffect(() => {
    toggle.current = togglePanel;
  });
  function togglePanel(panel: PanelId) {
    if (panel !== 'history') return;
    if (historyOpen && viewing) backToNote();
    chrome.onHistoryOpen(!historyOpen);
  }

  const block: NoteBlockType = snapshot?.block ?? 'paragraph';

  return (
    <div className="app">
      <TitleBar
        breadcrumb={[...chrome.breadcrumb, name]}
        breadcrumbTitle={chrome.breadcrumbTitle}
        branch="main"
        saveState={saveStateLabel(dirty, latestSnap, saveError)}
        saveStateTitle={saveError ?? SAVE_STATE_HINT}
        theme={chrome.theme}
        sidebarOpen={chrome.sidebarOpen}
        onToggleSidebar={chrome.onToggleSidebar}
        onToggleTheme={chrome.onToggleTheme}
      />
      <div className="app-main">
        {chrome.sidebar}
        <div className="app-content">
          {viewed && (
            <div className="compare-bar" role="toolbar" aria-label="Earlier version">
              <span className="compare-label">Viewing</span>
              <span className="compare-version">{pointLabel(viewed, now)}</span>
              <span className="compare-actions">
                {viewed.kind === 'session' && (
                  <button
                    type="button"
                    className="button"
                    onClick={() =>
                      setDialog({ version: viewed.version, of: pointLabel(viewed, now) })
                    }
                  >
                    Save as snapshot…
                  </button>
                )}
                <button type="button" className="button" onClick={backToNote}>
                  Back to now
                </button>
                <button type="button" className="button button-primary" onClick={restore}>
                  Restore this version
                </button>
              </span>
            </div>
          )}
          <NoteWorkspace
            hidden={viewed !== undefined}
            toolbar={
              <ElementToolbar
                label="Text styles and panels"
                items={NOTE_ITEMS}
                current={block}
                panels={NOTE_PANELS}
                openPanels={historyOpen ? new Set(['history']) : new Set()}
                onSelect={(type) => controller.current?.setBlockType(type as NoteBlockType)}
                onTogglePanel={togglePanel}
                onEscape={() => controller.current?.focus()}
                focusRef={focusToolbar}
              />
            }
          >
            <NoteView
              initialBlocks={[]}
              onReady={onReady}
              onUpdate={setSnapshot}
              onChange={onChange}
              onEscape={() => focusToolbar.current?.()}
              autoFocus={chrome.autoFocus}
            />
          </NoteWorkspace>
          {viewedBlocks && (
            <section className="workspace" aria-label="Earlier version">
              <div className="page-column">
                <div className="note-sheet">
                  <NoteStatic blocks={viewedBlocks} />
                </div>
              </div>
            </section>
          )}
        </div>
        {historyOpen && (
          <HistoryPanel
            points={points}
            nowTitle={changesLabel(dirty, latestSnap)}
            edited={null}
            lastSaved={lastSaved}
            saveError={saveError}
            comparing={viewing}
            selectedBadge="Viewing"
            now={now}
            onSelect={select}
            onSaveSnapshot={() => setDialog({ of: null })}
            onClose={() => togglePanel('history')}
          />
        )}
      </div>
      <footer className="statusbar">
        <span>Note</span>
        <span className="statusbar-element">
          <strong>{noteBlockInfo(block).label}</strong>
        </span>
      </footer>
      {dialog && (
        <SnapshotDialog
          nextDraft={store.nextDraft()}
          of={dialog.of}
          onSave={(snapshotName, draft) => saveSnapshot(snapshotName, draft, dialog.version)}
          onCancel={() => {
            setDialog(null);
            if (!viewing) requestAnimationFrame(() => controller.current?.focus());
          }}
        />
      )}
    </div>
  );
}
