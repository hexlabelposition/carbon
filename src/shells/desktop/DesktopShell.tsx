import { lazy, Suspense, useCallback, useEffect, useMemo } from "react";
import { useCommands } from "../../features/commands/commands";
import { onHistoryPanelAsked } from "../../features/history/history-preview";
import { historyEnabledPreference } from "../../features/history/history-options";
import { graphEnabledPreference } from "../../features/graph/graph-options";
import { homeEnabledPreference } from "../../features/home/home-options";
import { calendarEnabledPreference } from "../../features/calendar/calendar-options";
import { notificationsEnabledPreference } from "../../features/notifications/notification-options";
import { useT } from "../../features/i18n/i18n";
import { useAppSettings } from "../../features/settings/app-settings";
import {
  toggleToolbar,
  toolbarPreference,
} from "../../features/settings/toolbar";
import { SettingsOpener } from "../../features/settings/Settings";
import {
  hiddenTopRowButtonsPreference,
  type TopRowButtonId,
} from "../../features/settings/top-row-buttons";
import { StartScreen } from "../../features/start/StartScreen";
import { timing } from "../../features/vault/timing";
import { StartupHost } from "../../features/startup/StartupHost";
import {
  NotificationsButton,
  NotificationsDialog,
} from "../../features/notifications/NotificationsButton";
import { useVaultSession } from "../../features/vault/vault-session";
import { SandboxButton } from "../../features/sandbox/SandboxButton";
import { WorkspaceProvider } from "../../features/workspace/WorkspaceProvider";
import { Sidebar } from "./sidebar/Sidebar";
import { HeaderMenu } from "./top-row/HeaderMenu";
import { useContextMenuGuard } from "./guards/use-context-menu-guard";
import { useTabFocusGuard } from "./guards/use-tab-focus-guard";
import { useEmojiChooserGuard } from "./guards/use-emoji-chooser-guard";
import { EmojiPicker } from "../../features/emoji/EmojiPicker";
import { useClickFocusGuard } from "./guards/use-click-focus-guard";
import { useReadyToShow } from "./guards/use-ready-to-show";
import { useFileDropGuard } from "./guards/use-file-drop-guard";
import { AppMark } from "./top-row/AppMark";
import { HomeButton } from "./top-row/HomeButton";
import { PanelToggle } from "./top-row/PanelToggle";
import { GraphButton } from "./top-row/GraphButton";
import { CalendarButton } from "./top-row/CalendarButton";
import {
  noteMinFraction,
  panelWidth,
  TOOLBAR_WIDTH,
  toolbarFraction,
} from "./panels/layout";
import { usePanelsAccess } from "./panels/use-panels-access";
import { usePanelShortcuts, useRightPanel } from "./right-panel/use-panels";
import { useSidebar } from "./sidebar/use-sidebar";
import { useSidebarView } from "./sidebar/use-sidebar-view";
import { DragStrip, WindowControls } from "./top-row/WindowControls";
import {
  useFullscreenShortcut,
  useWindowShape,
  type WindowFrame,
} from "./top-row/window-frame";
import { useShortcutLabel } from "../../features/shortcuts/shortcuts";
import { SidebarContent } from "./sidebar/SidebarContent";
import { ToolbarHost } from "./toolbar/ToolbarHost";
import { NoteArea } from "./note-area/NoteArea";
import {
  CommandPaletteHost,
  LayoutsHost,
  QuickSwitcherHost,
  SearchHost,
  TabSwitcherHost,
  NotePickerHost,
  TemplatePickerHost,
} from "./DialogHosts";

// Dev builds only: in a release build the condition is false at build time
// and it is not bundled.
const DevButton = import.meta.env.DEV
  ? lazy(() => import("../../dev/DevButton"))
  : null;

/**
 * The desktop layout: the left panel, the main area and the right panel.
 * It decides which features are mounted and where; what they do lives in
 * their hooks (ARCHITECTURE.md, section 8).
 */
export function DesktopShell({
  frame,
  showInFileManager,
}: {
  frame: WindowFrame;
  /** Opens the file manager of the system at an absolute path. */
  showInFileManager?: (path: string) => Promise<void>;
}) {
  // The first frame the app draws: the window shows something (C-602).
  useEffect(() => {
    requestAnimationFrame(() => {
      timing.shownAt ??= performance.now();
    });
  }, []);
  useWindowShape(frame);
  useFullscreenShortcut(frame);
  const t = useT();
  const { vault, sandbox, close, restoring } = useVaultSession();
  const { recentVaults } = useAppSettings();
  const sidebar = useSidebar();
  const { collapsed, toggle: toggleSidebar } = sidebar;
  const revealSidebar = useCallback(() => {
    if (collapsed) toggleSidebar();
  }, [collapsed, toggleSidebar]);
  const rightPanel = useRightPanel();
  const { toggle: toggleRightPanel } = rightPanel;
  const { resize: resizeSidebar, usual: sidebarUsual } = sidebar;
  const { resize: resizeRightPanel, usual: rightUsual } = rightPanel.width;
  /** Both side panels back at their usual widths, open or shut. */
  const resetPanelWidths = useCallback(() => {
    resizeSidebar(sidebarUsual);
    resizeRightPanel(rightUsual);
  }, [resizeSidebar, sidebarUsual, resizeRightPanel, rightUsual]);
  // Shown or hidden here, in the settings and by its shortcut alike.
  const toolbarOpen = toolbarPreference.use();
  // The two side panels never cover each other: each is at most as wide
  // as the window less the toolbar, the other panel and the narrowest
  // notes between them. As drawn (`panelWidth`), so as it is dragged.
  const rightOpen = rightPanel.open;
  const rightFraction = rightPanel.width.fraction;
  const sidebarFraction = sidebar.fraction;
  /** The sidebar as it is drawn, as a share of the window. */
  const drawnSidebar = useCallback(
    () =>
      collapsed
        ? 0
        : Math.min(
            sidebarFraction,
            1 - toolbarFraction(toolbarOpen) - noteMinFraction(),
          ),
    [collapsed, sidebarFraction, toolbarOpen],
  );
  const startFraction = useCallback(
    () => toolbarFraction(toolbarOpen) + drawnSidebar(),
    [toolbarOpen, drawnSidebar],
  );
  const sidebarRoom = useCallback(() => {
    const note = noteMinFraction();
    // The right panel as it is drawn: made narrower by the sidebar, if
    // that was opened wide while it was shut (`NoteArea`).
    const right = rightOpen
      ? Math.min(rightFraction, 1 - startFraction() - note)
      : 0;
    return 1 - toolbarFraction(toolbarOpen) - right - note;
  }, [toolbarOpen, rightOpen, rightFraction, startFraction]);
  const toolbarWidth = toolbarOpen ? TOOLBAR_WIDTH : "0px";
  const sidebarWidth = panelWidth(sidebar.fraction, toolbarWidth);
  useFileDropGuard();
  useContextMenuGuard();
  // Hidden from the menu of the right button on the top row.
  const hiddenButtons = hiddenTopRowButtonsPreference.use();
  const graphEnabled = graphEnabledPreference.use();
  const shownButton = (id: TopRowButtonId) => !hiddenButtons.includes(id);
  // The start page's button not while its module is off.
  const homeButton = homeEnabledPreference.use() && shownButton("home");
  // The graph's button not while its module is off.
  const graphButton = graphEnabled && !hiddenButtons.includes("graph");
  // Nor the calendar's.
  const calendarButton =
    calendarEnabledPreference.use() && !hiddenButtons.includes("calendar");
  // Nor the bell, while the notifications are off.
  const notificationsEnabled = notificationsEnabledPreference.use();
  const notificationsButton =
    notificationsEnabled && !hiddenButtons.includes("notifications");
  useTabFocusGuard();
  useEmojiChooserGuard();
  useClickFocusGuard();
  // Nothing shows while the vault left open is opened again: then the
  // interface fades in whole.
  const shown = useReadyToShow(!restoring);
  const leftShortcut = useShortcutLabel("shell.sidebar");
  const rightShortcut = useShortcutLabel("shell.rightPanel");
  const toolbarShortcut = useShortcutLabel("shell.toolbar");

  const sidebarView = useSidebarView();
  const { show: showSidebarView } = sidebarView;
  const panelsAccess = usePanelsAccess(sidebar, sidebarView, rightPanel);
  const { toggleView: toggleRightView, show: showRightView } = rightPanel;
  const historyEnabled = historyEnabledPreference.use();
  // The menu of a note asks for its history.
  useEffect(
    () => onHistoryPanelAsked(() => showRightView("history")),
    [showRightView],
  );
  usePanelShortcuts(
    // A dialog open too: the panels show or hide below it, as the window
    // buttons work (`AppDialog` leaves the top row out).
    vault !== null,
    toggleSidebar,
    toggleRightPanel,
    toggleToolbar,
  );

  useCommands(
    useMemo(() => {
      if (vault === null) return [];
      return [
        {
          id: "shell.sidebar",
          title: t("shell.toggleLeftPanel"),
          shortcut: leftShortcut,
          run: toggleSidebar,
        },
        {
          id: "shell.rightPanel",
          title: t("shell.toggleRightPanel"),
          shortcut: rightShortcut,
          run: toggleRightPanel,
        },
        {
          id: "shell.toolbar",
          title: t("shell.toggleToolbar"),
          shortcut: toolbarShortcut,
          run: toggleToolbar,
        },
        {
          id: "shell.resetPanelWidths",
          title: t("shell.resetPanelWidths"),
          run: resetPanelWidths,
        },
        {
          id: "shell.outline",
          title: t("shell.toggleOutline"),
          run: () => toggleRightView("outline"),
        },
        {
          id: "shell.backlinks",
          title: t("shell.toggleBacklinks"),
          run: () => toggleRightView("backlinks"),
        },
        ...(graphEnabled
          ? [
              {
                id: "shell.localGraph",
                title: t("shell.toggleLocalGraph"),
                run: () => toggleRightView("graph"),
              },
            ]
          : []),
        ...(historyEnabled
          ? [
              {
                id: "shell.history",
                title: t("shell.toggleHistory"),
                run: () => toggleRightView("history"),
              },
            ]
          : []),
        {
          id: "shell.files",
          title: t("shell.showFiles"),
          run: () => {
            revealSidebar();
            showSidebarView("files");
          },
        },
        {
          id: "shell.bookmarks",
          title: t("shell.showBookmarks"),
          run: () => {
            revealSidebar();
            showSidebarView("bookmarks");
          },
        },
        {
          id: "shell.tags",
          title: t("shell.showTags"),
          run: () => {
            revealSidebar();
            showSidebarView("tags");
          },
        },
        {
          id: "shell.properties",
          title: t("shell.showProperties"),
          run: () => {
            revealSidebar();
            showSidebarView("properties");
          },
        },
        {
          id: "shell.drafts",
          title: t("shell.showDrafts"),
          run: () => {
            revealSidebar();
            showSidebarView("drafts");
          },
        },
        {
          id: "shell.trash",
          title: t("shell.showTrash"),
          run: () => {
            revealSidebar();
            showSidebarView("trash");
          },
        },
        { id: "shell.closeVault", title: t("shell.closeVault"), run: close },
      ];
    }, [
      t,
      vault,
      historyEnabled,
      graphEnabled,
      toggleSidebar,
      toggleRightPanel,
      toggleRightView,
      resetPanelWidths,
      revealSidebar,
      showSidebarView,
      close,
      leftShortcut,
      rightShortcut,
      toolbarShortcut,
    ]),
  );

  return (
    // The background stays: the window is transparent, it would show the
    // desktop. What stands on it fades in.
    <div
      className={`flex h-dvh flex-col overflow-hidden bg-bg text-ui text-fg *:transition-opacity *:duration-200 *:ease-out motion-reduce:*:transition-none ${
        shown ? "" : "*:opacity-0"
      }`}
    >
      <AppMark />
      <HeaderMenu enabled={vault !== null} />
      <WindowControls
        frame={frame}
        sandbox={sandbox ? <SandboxButton /> : undefined}
        dev={
          DevButton !== null && shownButton("dev") ? (
            <Suspense fallback={null}>
              <DevButton vault={vault} />
            </Suspense>
          ) : undefined
        }
        tools={
          vault !== null &&
          (homeButton ||
            graphButton ||
            calendarButton ||
            notificationsButton) ? (
            <>
              {homeButton && <HomeButton />}
              {graphButton && <GraphButton />}
              {calendarButton && <CalendarButton vault={vault} />}
              {notificationsButton && <NotificationsButton />}
            </>
          ) : undefined
        }
        panels={
          vault !== null && (shownButton("left") || shownButton("right")) ? (
            <>
              {shownButton("left") && (
                <PanelToggle
                  side="left"
                  open={!sidebar.collapsed}
                  shortcut={leftShortcut}
                  onToggle={toggleSidebar}
                />
              )}
              {shownButton("right") && (
                <PanelToggle
                  side="right"
                  open={rightPanel.open}
                  shortcut={rightShortcut}
                  onToggle={toggleRightPanel}
                />
              )}
            </>
          ) : undefined
        }
      />
      <div className="flex min-h-0 flex-1">
        {vault === null ? (
          <main className="flex min-w-0 flex-1 flex-col">
            <DragStrip room roomStart />
            <div className="min-h-0 flex-1 overflow-auto">
              {/* While the vault left open at the last start is opened
                  again, nothing: the start screen would only flash. */}
              {!restoring && <StartScreen />}
            </div>
          </main>
        ) : (
          <WorkspaceProvider
            key={vault.root}
            vault={vault}
            initial={
              recentVaults.find((v) => v.path === vault.root)?.lastOpenedNote ??
              null
            }
          >
            <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
              <NoteArea
                vault={vault}
                right={rightPanel}
                startWidth={`calc(${toolbarWidth} + ${
                  sidebar.collapsed ? "0px" : sidebarWidth
                })`}
                startFraction={startFraction}
                start={
                  <>
                    <ToolbarHost
                      open={toolbarOpen}
                      sidebarOpen={!sidebar.collapsed}
                      sidebarView={sidebarView}
                      revealSidebar={revealSidebar}
                      toggleSidebar={toggleSidebar}
                    />
                    <Sidebar
                      open={!sidebar.collapsed}
                      fraction={sidebar.fraction}
                      usual={sidebar.usual}
                      width={sidebarWidth}
                      room={sidebarRoom}
                      onResize={sidebar.resize}
                      onNudge={sidebar.nudge}
                      onClose={sidebar.close}
                    >
                      <SidebarContent
                        vault={vault}
                        view={sidebarView}
                        reveal={revealSidebar}
                        showInFileManager={showInFileManager}
                      />
                    </Sidebar>
                  </>
                }
              />
            </main>
            <QuickSwitcherHost vault={vault} />
            <TabSwitcherHost vault={vault} />
            <LayoutsHost vault={vault} panels={panelsAccess} />
            <NotePickerHost vault={vault} />
            <TemplatePickerHost vault={vault} />
            <SearchHost vault={vault} />
            <StartupHost vault={vault} />
          </WorkspaceProvider>
        )}
      </div>
      <EmojiPicker />
      {/* Not on the start screen: there a vault is opened or made. */}
      {vault !== null && (
        <>
          <CommandPaletteHost />
          <SettingsOpener />
          {notificationsEnabled && <NotificationsDialog />}
        </>
      )}
    </div>
  );
}
