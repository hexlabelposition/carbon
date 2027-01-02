import type { Vault } from "@carbon/core";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useSteadyPanes } from "../../../features/editor/use-steady-panes";
import { noteKey } from "../../../features/editor/note-key";
import { NoteEditor } from "../../../features/editor/NoteEditor";
import { FileView } from "../../../features/media/FileView";
import { fileTypeOf } from "../../../features/media/media-file";
import { useNoteMode } from "../../../features/editor/header/use-note-mode";
import { OutlinePanel } from "../../../features/outline/OutlinePanel";
import {
  leaveHome,
  setStartShown,
  useHome,
  useHomeCommand,
} from "../../../features/home/home";
import { useRandomNote } from "../../../features/random-note/use-random-note";
import { useUniqueNote } from "../../../features/unique-note/use-unique-note";
import { useDailyNote } from "../../../features/daily-notes/use-daily-note";
import { useNewNoteFromTemplate } from "../../../features/templates/use-new-note-from-template";
import { useOutline } from "../../../features/outline/use-outline";
import { useGraphView } from "../../../features/graph/use-graph-view";
import { useT } from "../../../features/i18n/i18n";
import { useWorkspaceShortcuts } from "../../../features/workspace/use-workspace-shortcuts";
import { useCommandShortcuts } from "../../../features/shortcuts/use-command-shortcuts";
import {
  useWorkspace,
  type Edge,
  type PaneInfo,
} from "../../../features/workspace/workspace";
import {
  startDrag,
  type DraggedItem,
} from "../../../features/workspace/workspace-drag";
import { HistoryButtons } from "../../../features/workspace/HistoryButtons";
import { TabBar } from "../top-row/TabBar";
import { PaneDropZone } from "./PaneDropZone";
import { SplitLayout } from "./SplitLayout";
import { ResizeHandle } from "../panels/ResizeHandle";
import { SlidePanel } from "../panels/SlidePanel";
import { noteMinFraction, panelWidth } from "../panels/layout";
import { type RightPanel } from "../right-panel/use-panels";
import { GraphView } from "../graph-views";
import { RightPanelContent } from "../right-panel/RightPanelContent";
import { Watermark } from "./Watermark";
import {
  historyEnabledPreference,
  useHistoryOptions,
} from "../../../features/history/history-options";
import { closeVersion } from "../../../features/history/history-preview";
import { nameOf } from "../../../lib/paths";

interface NoteAreaProps {
  vault: Vault;
  /** The panel beside the note: its outline and the notes that link to it. */
  right: RightPanel;
  /**
   * What stands at the left, below the top row: the toolbar and the
   * sidebar. The top row of the top left pane runs on above them, from
   * the mark in the corner.
   */
  start: ReactNode;
  /** How wide `start` is now, as a CSS length. */
  startWidth: string;
  /** How wide `start` is now, as a share of the window width. */
  startFraction: () => number;
}

/**
 * The main area of the workspace: the panes of notes, split side by side
 * and one above another (`SplitLayout`), each with its tabs, and beside
 * them the panels that are open: the outline of the note and its
 * backlinks, one above the other. The toolbar and the sidebar stand at
 * the left of the panes, below the tabs of the top left one.
 */
export function NoteArea({
  vault,
  right,
  start,
  startWidth,
  startFraction,
}: NoteAreaProps) {
  const workspace = useWorkspace();
  const t = useT();
  useWorkspaceShortcuts();
  useCommandShortcuts();
  useRandomNote(vault);
  useUniqueNote(vault);
  useDailyNote(vault);
  useNewNoteFromTemplate(vault);
  const noteMode = useNoteMode();
  const outline = useOutline();
  const graph = useGraphView();
  useHomeCommand();
  useHistoryOptions(vault);
  const home = useHome();
  const { path, open } = workspace;
  // A version shown is of the note it was picked for: another note, or
  // none, puts it away.
  useEffect(() => closeVersion(), [path]);
  // Nor is one shown while the history is turned off.
  const historyEnabled = historyEnabledPreference.use();
  useEffect(() => {
    if (!historyEnabled) closeVersion();
  }, [historyEnabled]);
  const { close: closeGraph } = graph;
  // The start page takes the place of the graph too.
  const [homeBefore, setHomeBefore] = useState(home);
  if (homeBefore !== home) {
    setHomeBefore(home);
    if (home && graph.open) closeGraph();
  }
  // A note opened from anywhere, the graph or the sidebar, takes the
  // place of the graph. Not the note that is next once a tab is closed:
  // the tabs stay above the graph, and can be closed there.
  const tabCount = workspace.tabs.length;
  const [graphFor, setGraphFor] = useState({ path, tabCount });
  if (graphFor.path !== path || graphFor.tabCount !== tabCount) {
    setGraphFor({ path, tabCount });
    const closed = tabCount < graphFor.tabCount;
    if (graph.open && graphFor.path !== path && !closed) closeGraph();
  }
  const openFromGraph = useCallback(
    (note: string, newTab: boolean, at?: number) => {
      open(note, { target: newTab ? "newTab" : "here", at });
      closeGraph();
    },
    [open, closeGraph],
  );
  /** The edge of the right panel is being dragged: it does not glide. */
  const [resizingRight, setResizingRight] = useState(false);
  /**
   * How wide the right panel is open: as wide as it was made, but never
   * over what stands at the left, with the narrowest notes between, such
   * as the sidebar opened wide while it was shut, or a window made
   * narrower.
   */
  const rightWidth = panelWidth(right.width.fraction, startWidth);
  const rightRoom = useCallback(
    () => 1 - startFraction() - noteMinFraction(),
    [startFraction],
  );

  const rightPanel = (
    // The handle beside the panel, not in it, which would cut it.
    <div className="relative flex h-full shrink-0">
      {right.open && (
        <ResizeHandle
          side="right"
          label={t("shell.resizeRightPanel")}
          fraction={right.width.fraction}
          usual={right.width.usual}
          onResize={right.width.resize}
          onNudge={right.width.nudge}
          onClose={right.close}
          room={rightRoom}
          onDragging={setResizingRight}
        />
      )}
      <SlidePanel
        open={right.open}
        side="right"
        // As the sidebar: at its narrowest its edge meets the buttons in
        // the corner above it.
        width={rightWidth}
        animate={!resizingRight}
        keepMounted={false}
      >
        <RightPanelContent
          vault={vault}
          path={path}
          view={right.view}
          onShow={right.show}
          outline={
            <OutlinePanel
              headings={outline.headings}
              current={outline.current}
              onReveal={outline.reveal}
            />
          }
        />
      </SlidePanel>
    </div>
  );

  // No note open, the start page or the graph shown: the watermark or the
  // graph in place of the notes. The tabs stay above.
  const panes = path === null || graph.open || home ? [] : workspace.panes;
  // The start page is on the screen: the button of the toolbar shows it
  // pressed, also with the last tab closed.
  const startShown = panes.length === 0 && !graph.open;
  useEffect(() => setStartShown(startShown), [startShown]);
  // The graph opened takes the place of the start page.
  useEffect(() => {
    if (graph.open) leaveHome();
  }, [graph.open]);
  // What is drawn of them: a note that comes takes the place of the one
  // there once it can be drawn whole.
  const { layout, activePaneId, activeTabId } = workspace;
  const noPanes = panes.length === 0;
  const livePanes = workspace.panes;
  const shown = useSteadyPanes(
    vault,
    useMemo(
      () =>
        noPanes || layout === null
          ? null
          : { layout, panes: livePanes, activePaneId, activeTabId },
      [noPanes, layout, livePanes, activePaneId, activeTabId],
    ),
  );
  const split = shown !== null && shown.panes.length > 1;
  const shownTab = shown?.activeTabId ?? null;

  /** The toolbar and the sidebar, at the left below the top row. */
  const strip = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  // How wide they are, also as the sidebar slides: the top row runs on
  // over them, from the mark in the corner.
  useLayoutEffect(() => {
    const element = strip.current;
    const target = area.current;
    if (element === null || target === null) return;
    const observer = new ResizeObserver(() =>
      target.style.setProperty("--cb-start-width", `${element.offsetWidth}px`),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /** A tab or a pane dropped on the row of tabs: a tab there. */
  const dropOnRow = (item: DraggedItem, index: number) => {
    if (item.kind === "tab") workspace.moveTab(item.id, { index });
    else workspace.movePane(item.id, { index });
  };
  /** A tab or a pane dropped at a side of a pane: a new pane there. */
  const dropOnPane = (pane: number) => (item: DraggedItem, edge: Edge) => {
    if (item.kind === "tab") workspace.moveTab(item.id, { pane, edge });
    else workspace.movePane(item.id, { pane, edge });
  };

  const topRow = (
    <TabBar
      tabs={workspace.tabs.map((tab) => ({
        id: tab.id,
        label: nameOf(tab.path).replace(/\.md$/i, ""),
        title: tab.notes.join(" · "),
        panes: tab.notes.length,
      }))}
      // On the start page and the graph no tab is shown: their buttons in
      // the row are lit.
      activeId={home || graph.open ? null : workspace.activeTabId}
      onActivate={(id) => {
        // Also the tab of the note the graph was opened over.
        closeGraph();
        workspace.activateTab(id);
      }}
      onClose={workspace.closeTab}
      onDrop={dropOnRow}
      onSplit={(id, direction) => {
        closeGraph();
        const tab = workspace.tabs.find((t) => t.id === id);
        if (tab !== undefined) workspace.split(tab.pane, direction);
      }}
      // It starts at the left edge, under the mark, and its right end holds
      // the window buttons: what the right panel does not cover of them.
      leaveRoomStart
      leaveRoom
    />
  );

  const renderPane = (pane: PaneInfo) => {
    const index = shown?.panes.findIndex((p) => p.id === pane.id) ?? 0;
    const active = pane.id === shown?.activePaneId;
    const file = fileTypeOf(pane.path);
    const history = (
      <HistoryButtons
        canGoBack={pane.canGoBack}
        canGoForward={pane.canGoForward}
        onBack={workspace.back}
        onForward={workspace.forward}
      />
    );
    return (
      <section
        aria-label={split ? t("shell.pane", { number: index + 1 }) : undefined}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col"
        // The pane the user works in is the one keys and the rest of the app
        // act on: its note pressed, not the sidebar. On the press, before
        // the click, so back and forward act on it.
        onMouseDownCapture={() => workspace.focusPane(pane.id)}
        onFocusCapture={() => workspace.focusPane(pane.id)}
      >
        {file !== null ? (
          <div className="min-h-0 flex-1">
            <FileView
              key={pane.path}
              kind={file.kind}
              vault={vault}
              path={pane.path}
              history={history}
            />
          </div>
        ) : (
          <div className="min-h-0 flex-1">
            <NoteEditor
              key={noteKey(pane.path)}
              vault={vault}
              path={pane.path}
              history={history}
              mode={noteMode.mode}
              onModeChange={noteMode.setMode}
              // One outline: of the note in the active pane.
              outline={active ? outline.link : undefined}
              active={active}
              // With several panes, the bars of the ones not worked in are dimmed.
              dimmed={split && !active}
              onDragPane={(event) =>
                startDrag(event, { kind: "pane", id: pane.id })
              }
              // The menu of the note closes its pane, or its tab when it
              // is alone in it, and takes it out to a tab of its own.
              onCloseTab={
                split || shownTab === null
                  ? undefined
                  : () => workspace.closeTab(shownTab)
              }
              onClosePane={
                split ? () => workspace.closePane(pane.id) : undefined
              }
              onMoveToNewTab={
                split
                  ? () =>
                      workspace.movePane(pane.id, {
                        index: workspace.tabs.length,
                      })
                  : undefined
              }
              onSplit={(direction) => workspace.split(pane.id, direction)}
            />
          </div>
        )}
        {shownTab !== null && (
          <PaneDropZone
            pane={pane.id}
            tab={shownTab}
            onDrop={dropOnPane(pane.id)}
          />
        )}
      </section>
    );
  };

  return (
    <div
      ref={area}
      className="flex min-h-0 flex-1"
      // What the right panel covers of the window buttons above it: the
      // top row leaves room for the rest (WINDOW_CONTROLS_ROOM).
      style={
        {
          "--cb-right-panel-cover": right.open ? rightWidth : "0px",
        } as CSSProperties
      }
    >
      {/* The same element whatever the note area shows, so the sidebar
          keeps its state. Below the top row. */}
      <div ref={strip} className="flex shrink-0 flex-col">
        <div aria-hidden="true" className="h-bar shrink-0" />
        <div className="flex min-h-0 flex-1">{start}</div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Pulled out over the toolbar and the sidebar, to the mark. */}
        <div
          style={{
            marginLeft: `calc(-1 * var(--cb-start-width, ${startWidth}))`,
          }}
        >
          {topRow}
        </div>
        {graph.open ? (
          <section
            aria-label={t("graph.title")}
            className="min-h-0 min-w-0 flex-1"
          >
            <Suspense fallback={null}>
              <GraphView
                vault={vault}
                current={path}
                onOpen={openFromGraph}
                onClose={closeGraph}
              />
            </Suspense>
          </section>
        ) : shown === null ? (
          <div className="min-w-0 flex-1">
            <Watermark label={t("shell.noNoteOpen")} />
          </div>
        ) : (
          <SplitLayout
            layout={shown.layout}
            renderPane={renderPane}
            onResize={workspace.resizeSplit}
          />
        )}
      </div>
      {rightPanel}
    </div>
  );
}
