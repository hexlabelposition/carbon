import type { NotePath, Vault } from "@carbon/core";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import { useT } from "../i18n/i18n";
import { useWorkspace, type SplitDirection } from "../workspace/workspace";
import { ConflictDialog } from "./ConflictDialog";
import { MarkdownEditor, type NoteName } from "./MarkdownEditor";
import { NoteTitleField } from "./header/NoteTitleField";
import type { OutlineLink } from "./outline";
import { useCursorCommands } from "./use-cursor-commands";
import { useNoteDocument } from "./use-note-document";
import { ImageViewer } from "./images/ImageViewer";
import { useNoteImages } from "./images/use-note-images";
import { useWheelTextSize } from "./use-wheel-text-size";
import { useNoteLinks } from "./links/use-note-links";
import { useNoteTags } from "./links/use-note-tags";
import { useNoteTitle } from "./header/use-note-title";
import { cx } from "../../ui/cx";
import { ScrollArea } from "../../ui/ScrollArea";
import { NoteStatsBar } from "./stats/NoteStatsBar";
import type { NoteStats } from "./stats/note-stats";
import { focusOnOpenPreference } from "../settings/editor-options";
import {
  formatBarPreference,
  inlineTitlePreference,
  noteBordersPreference,
  noteWidthPreference,
} from "../settings/note-style";
import type { EditorView } from "@codemirror/view";
import { FormatBar } from "./formatting/FormatBar";
import type { NoteMode } from "./header/use-note-mode";
import { useFormatNote } from "./formatting/use-format-note";
import { useExportPdf } from "./export/use-export-pdf";
import { useFoldCommands } from "./folding/use-fold-commands";
import { useInsertFootnote } from "./formatting/use-insert-footnote";
import { useFormatCommands } from "./formatting/use-format-commands";
import { useTemplateCommands } from "../templates/use-template-commands";
import { NoteHeader } from "./header/NoteHeader";
import { SaveIndicator } from "./stats/SaveIndicator";
import { ErrorBanner } from "../../ui/ErrorBanner";
import { useNoteComposer } from "../composer/use-note-composer";
import { useDeleteNote } from "./header/use-delete-note";
import { useVersionPreview } from "../history/history-preview";
import { VersionView } from "../history/VersionView";

interface NoteEditorProps {
  vault: Vault;
  path: NotePath;
  /** Back and forward, at the start of the bar above the note. */
  history?: ReactNode;
  /** Live preview, the raw Markdown, or to read: only tasks can be ticked. */
  mode: NoteMode;
  onModeChange: (mode: NoteMode) => void;
  /** Where the headings of the note go. */
  outline?: OutlineLink;
  /** The editor the user works in: see `MarkdownEditor`. */
  active?: boolean;
  /** Closes the tab the note is open in, from the menu of the editor. */
  onCloseTab?: () => void;
  /** Opens the note in a new pane, from the menu of the editor. */
  onSplit?: (direction: SplitDirection) => void;
  /** Closes the pane of the note, in a split tab, from the menu of the editor. */
  onClosePane?: () => void;
  /** Takes the pane out to a tab of its own, from the menu of the editor. */
  onMoveToNewTab?: () => void;
  /**
   * The pane can be dragged by its bar, by the room its buttons and name
   * leave: called as the drag starts.
   */
  onDragPane?: (event: DragEvent) => void;
  /** The pane is not the one worked in: the bar above the note is dimmed. */
  dimmed?: boolean;
}

/**
 * The editor of one note, with back and forward, its name and save state
 * above it. Mount it with `key={noteKey(path)}`, so each note gets an
 * editor of its own, and keeps it when it is renamed: `path` changes only
 * then.
 */
export function NoteEditor({
  vault,
  path,
  history,
  mode,
  onModeChange,
  outline,
  active = false,
  onCloseTab,
  onSplit,
  onClosePane,
  onMoveToNewTab,
  onDragPane,
  dimmed = false,
}: NoteEditorProps) {
  const t = useT();
  const readingMode = mode === "reading";
  const [note, actions, { lead }] = useNoteDocument(vault, path);
  const images = useNoteImages(
    vault,
    path,
    note.status === "ready" ? note.text : null,
  );
  const links = useNoteLinks(vault, path);
  const tags = useNoteTags(vault, path);
  const deleteNote = useDeleteNote(vault, path);
  /** The CodeMirror view, for the formatting bar and the commands. */
  const editorView = useRef<EditorView | null>(null);
  const getView = useCallback(() => editorView.current, []);
  const title = useNoteTitle(vault, path);
  const { name: fileName, rename } = title;
  const noteName = useMemo<NoteName>(
    () => ({ name: fileName, rename: (next) => void rename(next) }),
    [fileName, rename],
  );
  const { reveal } = useWorkspace();
  const wheelTextSize = useWheelTextSize();
  /** The user closed the conflict question without answering it. */
  const [postponed, setPostponed] = useState(false);
  /** For the bar below the note: once the editor has counted. */
  const [stats, setStats] = useState<NoteStats | null>(null);
  /**
   * Whether the note takes the focus once it is shown, read as it opens:
   * only the note of the active pane, as the settings choose.
   */
  const [focusAtOpen] = useState(() => active && focusOnOpenPreference.get());
  const inlineTitle = inlineTitlePreference.use();
  const showBorders = noteBordersPreference.use();
  const width = noteWidthPreference.use();
  const formatBar = formatBarPreference.use();
  const preview = useVersionPreview();
  // A version of the note, shown over its text in the active pane.
  const version = active && preview?.path === path ? preview : null;
  const formatNote = useFormatNote(getView, active, readingMode);
  useInsertFootnote(getView, active, readingMode);
  useFoldCommands(getView, active);
  useCursorCommands(getView, active, readingMode);
  const exportPdf = useExportPdf(
    path,
    getView,
    active,
    images.host,
    links.host,
  );
  useFormatCommands(getView, active, readingMode);
  useTemplateCommands(vault, path, getView, active, readingMode);
  const composer = useNoteComposer(vault, path, getView, active, readingMode);
  const scroll = useRef<HTMLDivElement>(null);
  const shown = useRef(false);
  const ready = note.status === "ready" && images.ready;
  // The scroll takes the focus, not the text: no cursor is put anywhere
  // until a click, and the keys scroll the note.
  useLayoutEffect(() => {
    if (!ready || shown.current) return;
    shown.current = true;
    // Not from the file tree while it keeps it (`FileTree`).
    if (focusAtOpen && !document.activeElement?.matches("[data-keeps-focus]")) {
      scroll.current?.focus({ preventScroll: true });
    }
  }, [ready, focusAtOpen]);

  // Shown once its images in sight have their size (`useNoteImages`).
  if (note.status === "loading" || (note.status === "ready" && !images.ready)) {
    return null;
  }
  if (note.status === "error") {
    return (
      <p
        role="alert"
        className="flex h-full items-center justify-center px-8 text-center text-danger"
      >
        {t("start.couldNotOpen", { root: path, reason: note.message })}
      </p>
    );
  }

  const name = path.replace(/\.md$/i, "");
  /** Answers the conflict question; a new conflict asks again. */
  const answer = (resolve: () => void) => () => {
    setPostponed(false);
    resolve();
  };

  return (
    // Ctrl and the wheel anywhere over the note change its text size.
    <div ref={wheelTextSize} className="flex h-full flex-col">
      <NoteHeader
        path={path}
        title={title}
        history={history}
        mode={mode}
        onModeChange={onModeChange}
        formatNote={formatNote}
        onExportPdf={exportPdf.run}
        onMerge={composer.merge}
        onDelete={deleteNote.run}
        onDragPane={onDragPane}
        dimmed={dimmed}
      />
      {images.error !== null && (
        <ErrorBanner message={images.error} onDismiss={images.dismissError} />
      )}
      {links.error !== null && (
        <ErrorBanner message={links.error} onDismiss={links.dismissError} />
      )}
      {exportPdf.error !== null && (
        <ErrorBanner
          message={t("editor.exportFailed", { reason: exportPdf.error })}
          onDismiss={exportPdf.dismissError}
        />
      )}
      {deleteNote.error !== null && (
        <ErrorBanner
          message={t("editor.deleteFailed", { reason: deleteNote.error })}
          onDismiss={deleteNote.dismissError}
        />
      )}
      {composer.error !== null && (
        <ErrorBanner
          message={composer.error}
          onDismiss={composer.dismissError}
        />
      )}
      {/* The title above the text tells it itself, when it is shown. */}
      {title.error !== null && !inlineTitle && (
        <ErrorBanner
          message={t("editor.renameFailed", { reason: title.error })}
          onDismiss={title.dismissError}
        />
      )}
      {/* One scroll for the name and the text: the name scrolls away.
          No CSS glide: on a long jump the editor measures the lines it
          passes and sets `scrollTop` again to keep its place, and each of
          those would start a CSS glide anew, so the scroll stopped short.
          The outline glides by itself instead (`glideTo`). */}
      {/* The formatting bar floats over the bottom of the text. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ScrollArea
          ref={scroll}
          // Seen while the note scrolls, then gone: the text stands alone.
          autoHide
          rootClassName="flex-1"
          // The name and the editor fill the height: a click below the text
          // still puts the cursor in it. Grown by the text, never held to
          // the height of the view: the scrollbar watches its size, and
          // would not see the text grow with a larger text size.
          contentClassName="relative flex shrink-0 grow flex-col"
          // To read, the scroll takes the focus on a click, so Page Up and
          // Page Down, the arrows and Space scroll it: the text cannot. The
          // editor keeps a click from focusing it, so it is focused here.
          // To edit, it can be focused too, by a note that opens; a click
          // on the text still puts the cursor in the editor.
          tabIndex={-1}
          onMouseDown={(event) => {
            if (readingMode) event.currentTarget.focus({ preventScroll: true });
          }}
          className="flex flex-1 flex-col"
        >
          {/* Lines down both sides of the column of the note, as wide as
              its text and the whole height, the name above it too. At the
              full width they are there unseen: with it left, they glide
              in with the text, as they do from any other. */}
          {showBorders && (
            <div
              aria-hidden="true"
              className={cx(
                "cb-note-column pointer-events-none absolute inset-y-0 left-1/2 w-full max-w-(--cb-note-width) -translate-x-1/2 border-x",
                width === "full" ? "border-transparent" : "border-line",
              )}
            />
          )}
          {inlineTitle ? (
            <NoteTitleField title={title} readOnly={readingMode} />
          ) : (
            // Without the title, the text keeps some room below the bar.
            <div aria-hidden="true" className="h-8 shrink-0" />
          )}
          <MarkdownEditor
            text={note.text}
            revision={note.revision}
            label={path}
            notePath={path}
            onChange={actions.edited}
            peers={actions.connect}
            onSave={actions.saveNow}
            images={images.host}
            sourceMode={mode === "source"}
            readOnly={readingMode}
            outline={outline}
            active={active}
            links={links.host}
            tags={tags}
            // The note may be open in other panes too: only the active one goes.
            reveal={active && reveal?.path === path ? reveal : null}
            onStats={setStats}
            onCloseTab={onCloseTab}
            onSplit={onSplit}
            onClosePane={onClosePane}
            onMoveToNewTab={onMoveToNewTab}
            title={noteName}
            onExtract={composer.extract}
            onView={(view) => {
              editorView.current = view;
            }}
          />
        </ScrollArea>
        {formatBar && !readingMode && version === null && (
          <FormatBar view={() => editorView.current} />
        )}
        {/* Over the text, which stays: a version put back goes into it. */}
        {version !== null && (
          <div className="absolute inset-0 z-10 flex flex-col bg-bg">
            <VersionView vault={vault} path={path} preview={version} />
          </div>
        )}
      </div>
      <NoteStatsBar
        stats={stats}
        status={
          <SaveIndicator
            save={note.save}
            onRetry={actions.saveNow}
            onResolve={() => setPostponed(false)}
          />
        }
      />
      {images.shown !== null && (
        <ImageViewer image={images.shown} onClose={images.closeShown} />
      )}
      {/* Asked once, by one of the editors of the note. */}
      {note.save.status === "conflict" && !postponed && lead && (
        <ConflictDialog
          name={name}
          deletedOnDisk={note.deletedOnDisk}
          onKeepMine={answer(actions.keepMine)}
          onUseDisk={answer(actions.useDisk)}
          onLater={() => setPostponed(true)}
        />
      )}
    </div>
  );
}
