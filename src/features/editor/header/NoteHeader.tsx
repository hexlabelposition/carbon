import type { NotePath } from "@carbon/core";
import type { DragEvent, ReactNode } from "react";
import { useT } from "../../i18n/i18n";
import { NoteNameField } from "./NoteNameField";
import { Tooltip } from "../../../ui/Tooltip";
import {
  HEADER_PARTS,
  hiddenHeaderPreference,
  type HeaderPart,
} from "./bar-parts";
import { BarPartsMenu } from "./BarPartsMenu";
import type { MessageKey } from "../../i18n/i18n";
import { ContextMenu } from "@base-ui/react/context-menu";
import { formatBarPreference } from "../../settings/note-style";
import { NoteModeMenu } from "./NoteModeMenu";
import type { NoteMode } from "./use-note-mode";
import {
  FolderPathIcon,
  FormatNoteIcon,
  HistoryIcon,
  type IconComponent,
  KeyboardIcon,
  NoteModeIcon,
  NoteNameIcon,
} from "../../../ui/icons";
import type { NoteTitle } from "./use-note-title";
import { NoteMoreMenu } from "./NoteMoreMenu";

/**
 * The bar above a note: back and forward, its folder and name, the
 * buttons that tidy it up and show the formatting bar, its mode and the
 * menu of more. The
 * right button shows or hides each part but the name (`BarPartsMenu`).
 */
export function NoteHeader({
  path,
  title,
  history,
  mode,
  onModeChange,
  formatNote,
  onExportPdf,
  onMerge,
  onDelete,
  onDragPane,
  dimmed = false,
}: {
  path: NotePath;
  title: NoteTitle;
  history?: ReactNode;
  mode: NoteMode;
  onModeChange: (mode: NoteMode) => void;
  /** The format button, while the module of formatting is on. */
  formatNote: { run: () => void; shortcut?: string; enabled: boolean };
  /** Prints the note or saves it as PDF, from the menu of more. */
  onExportPdf: () => void;
  /** Moves the note to the trash, from the menu of more. */
  /** Merges the note into another: from its menu. */
  onMerge: () => void;
  onDelete: () => void;
  /**
   * The pane can be dragged by its bar, by the room its buttons and name
   * leave: called as the drag starts.
   */
  onDragPane?: (event: DragEvent) => void;
  /** The pane is not the one worked in: the bar is dimmed. */
  dimmed?: boolean;
}) {
  const t = useT();
  const readingMode = mode === "reading";
  const formatBar = formatBarPreference.use();
  const hiddenHeader = hiddenHeaderPreference.use();
  const shows = (part: HeaderPart) => !hiddenHeader.includes(part);
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        render={
          <header
            className={`flex h-11 shrink-0 items-center gap-1 border-b border-line px-1.5 ${
              dimmed ? "*:opacity-60" : ""
            }`}
          />
        }
        // Dragged by the room between its buttons and its name, not by
        // them: the name is typed in, the buttons pressed.
        onPointerDown={(event) => {
          event.currentTarget.draggable =
            onDragPane !== undefined &&
            event.target instanceof Element &&
            event.target.closest("button, input, textarea, a") === null;
        }}
        onDragStart={(event) => onDragPane?.(event)}
      >
        {shows("history") && history}
        <NoteNameField
          path={path}
          title={title}
          readOnly={readingMode}
          showFolder={shows("path")}
          showName={shows("name")}
        />
        {/* Nothing is formatted while reading: the buttons wait for
            editing. */}
        {formatNote.enabled && shows("format") && (
          <Tooltip
            label={t("editor.formatNote")}
            shortcut={formatNote.shortcut}
          >
            <button
              type="button"
              aria-label={t("editor.formatNote")}
              disabled={readingMode}
              className={headerButton}
              onClick={formatNote.run}
            >
              <FormatNoteIcon className="size-5" />
            </button>
          </Tooltip>
        )}
        {shows("formatBar") && (
          <Tooltip label={t("format.bar")}>
            <button
              type="button"
              aria-label={t("format.bar")}
              aria-pressed={formatBar}
              disabled={readingMode}
              className={`${headerButtonBase} ${
                formatBar && !readingMode ? "text-fg" : "text-muted"
              }`}
              onClick={() => formatBarPreference.set(!formatBar)}
            >
              <KeyboardIcon className="size-5" />
            </button>
          </Tooltip>
        )}
        {shows("mode") && <NoteModeMenu mode={mode} onChange={onModeChange} />}
        {/* Always there, at the right end: what else the note offers. */}
        <NoteMoreMenu
          onExportPdf={onExportPdf}
          onMerge={onMerge}
          onDelete={onDelete}
        />
      </ContextMenu.Trigger>
      <BarPartsMenu
        parts={
          formatNote.enabled
            ? HEADER_PARTS
            : HEADER_PARTS.filter((part) => part !== "format")
        }
        items={HEADER_ITEMS}
        hidden={hiddenHeaderPreference}
      />
    </ContextMenu.Root>
  );
}

/** A button of the bar: an icon in a square, faint while it cannot be used. */
const headerButtonBase =
  "flex size-8 shrink-0 items-center justify-center rounded-md transition-colors duration-100 hover:bg-selected hover:text-fg disabled:pointer-events-none disabled:opacity-40";
const headerButton = `${headerButtonBase} text-muted`;

/** The parts of the bar above a note, in its right-click menu. */
const HEADER_ITEMS: Record<
  HeaderPart,
  { label: MessageKey; icon: IconComponent }
> = {
  history: { label: "header.showHistory", icon: HistoryIcon },
  path: { label: "header.showPath", icon: FolderPathIcon },
  name: { label: "header.showName", icon: NoteNameIcon },
  format: { label: "header.showFormat", icon: FormatNoteIcon },
  formatBar: { label: "header.showFormatBar", icon: KeyboardIcon },
  mode: { label: "header.showMode", icon: NoteModeIcon },
};
