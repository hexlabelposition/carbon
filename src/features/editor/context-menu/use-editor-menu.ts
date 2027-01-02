import { redoDepth, undoDepth } from "@codemirror/commands";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { useRef, useState, type MouseEvent } from "react";
import { startCompletion } from "@codemirror/autocomplete";
import { log } from "../../log/log";
import { openEmojiPicker } from "../../emoji/open-emoji-picker";
import { useClipboard } from "../clipboard";
import { codeAt, type CodeAt } from "../code/code-at";
import { holdSelection } from "../held-selection";
import { insertLink, insertWikiLink } from "../formatting/insert-links";
import {
  changeListKind,
  listGroupAt,
  type ListGroup,
  type ListKind,
} from "../formatting/list-kind";
import { pasteIntoListItem } from "../formatting/list-paste";
import {
  markTasks,
  taskGroupAt,
  type TaskGroup,
} from "../formatting/task-group";
import {
  drawnSpanAt,
  releaseDrawnTable,
  selectDrawnSpan,
} from "../table/drawn-table";
import { inDrawnTable } from "../table/live-preview-table";
import {
  spanAfter,
  tableActions,
  tableCellAtPos,
  tableChange,
  tableSize,
  type TableAction,
  type TableSpan,
} from "../table/table-edit";
import { tableKey } from "../table/wide-tables";
import { columnKeys } from "../table/nowrap-columns";
import { drawnImageAt } from "../images/live-preview-image";
import { selectText } from "../live-preview/live-preview-frontmatter";
import { withImageFloat, type ImageFloat } from "../images/image-layout";
import { webLinkAt, type WebLink } from "../links/web-link";
import { firstHeading, type FirstHeading } from "../outline";
import { suggestionsFor } from "../spelling/spell-checker";
import type { SpellWord } from "../spelling/spell-words";
import { misspelledAt } from "../spelling/spelling";
import { isNoteChecked } from "../../spelling/spelling-options";
import type { NoteName } from "../MarkdownEditor";

/** The cell of a table the menu was opened on, and what can be done there. */
export interface MenuTable {
  span: TableSpan;
  actions: Record<TableAction, boolean>;
  /** What tells the table from the others of the note (`tableKey`). */
  key: string;
  /** The keys of the columns of the span (`columnKey`). */
  columns: string[];
}

/** The drawn image the menu was opened on, where its alt text is. */
export interface MenuImage {
  altFrom: number;
  altTo: number;
  alt: string;
}

/** The word spelled wrong the menu was opened on, and what it could be. */
export interface MenuMisspelled {
  word: SpellWord;
  suggestions: readonly string[];
}

/** What the menu was opened on, read as it opens. */
export interface MenuTarget {
  /** Whether text was selected. */
  selected: boolean;
  misspelled: MenuMisspelled | null;
  code: CodeAt | null;
  webLink: WebLink | null;
  table: MenuTable | null;
  image: MenuImage | null;
  /** The first heading of the note, if it was opened on it. */
  heading: FirstHeading | null;
  /** The list with tasks it was opened in, unless the note is read-only. */
  tasks: TaskGroup | null;
  /** The list it was opened in, unless the note is read-only. */
  list: ListGroup | null;
  /** Whether there were edits to undo and to redo. */
  steps: { undo: boolean; redo: boolean };
}

const NOWHERE: MenuTarget = {
  selected: false,
  misspelled: null,
  code: null,
  webLink: null,
  table: null,
  image: null,
  heading: null,
  tasks: null,
  list: null,
  steps: { undo: false, redo: false },
};

/**
 * The state and the actions of the menu of the right button in a note:
 * what it was opened on (`onContextMenuCapture` reads it), and what its
 * items do. Some of them wait until the menu is shut and the text has
 * the focus back (`later`): the emoji picker, a link to type, a rename.
 */
export function useEditorMenu({
  view,
  readOnly,
  notePath,
  title,
  onExtract,
}: {
  view: () => EditorView | null;
  readOnly: boolean;
  notePath?: string;
  title?: NoteName;
  onExtract?: () => void;
}) {
  const clipboard = useClipboard();
  const [target, setTarget] = useState<MenuTarget>(NOWHERE);
  /** Whether the text had the focus when the menu was asked for. */
  const focused = useRef(false);
  /** What to do once the menu is shut and the text has the focus back. */
  const pending = useRef<{
    emoji: boolean;
    link: "note" | "web" | null;
    rename: string | null;
    extract: boolean;
  }>({ emoji: false, link: null, rename: null, extract: false });

  function onContextMenuCapture(event: MouseEvent<HTMLDivElement>) {
    const editor = view();
    const element = event.target as HTMLElement;
    // A field of the editor, as the one of find, is not the text: no
    // menu there, nor the one of the WebView.
    if (editor === null || element.closest("input, textarea") !== null) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    focused.current = editor.hasFocus;
    // As in a text field: a press outside the selection moves the cursor
    // there, so "Paste" puts the text where the menu was opened.
    // Not on a drawn table, nor beside it: the cursor in it would show
    // its Markdown.
    const pos =
      element.closest(".cm-table-scroll") !== null
        ? null
        : editor.posAtCoords({ x: event.clientX, y: event.clientY });
    const at = pos !== null && inDrawnTable(editor.state, pos) ? null : pos;
    const { ranges } = editor.state.selection;
    const inside = ranges.some(
      (r) => !r.empty && r.from <= (at ?? -1) && (at ?? -1) <= r.to,
    );
    if (at !== null && !inside && !readOnly) {
      editor.dispatch({ selection: EditorSelection.cursor(at) });
    }
    const { main } = editor.state.selection;
    const first = at === null ? null : firstHeading(editor.state);
    // The selected cells of a drawn table, if it was opened in them.
    const span =
      drawnSpanAt(editor, element) ??
      (pos === null ? null : tableCellAtPos(editor.state, pos));
    const size = span === null ? null : tableSize(editor.state, span.from);
    const word =
      readOnly || at === null || !isNoteChecked(notePath)
        ? null
        : misspelledAt(editor, at);
    setTarget({
      misspelled:
        word === null
          ? null
          : { word, suggestions: suggestionsFor(word.text, word.languages) },
      selected: editor.state.selection.ranges.some((r) => !r.empty),
      code: at === null ? null : codeAt(editor.state, at, main),
      webLink: at === null ? null : webLinkAt(editor.state, at),
      image: readOnly ? null : drawnImageAt(editor, element),
      heading:
        first !== null && at !== null && first.from <= at && at <= first.to
          ? first
          : null,
      tasks: readOnly || at === null ? null : taskGroupAt(editor.state, at),
      list: readOnly || at === null ? null : listGroupAt(editor.state, at),
      table:
        span === null || size === null
          ? null
          : menuTable(editor.state.doc.lineAt(span.from).text, span, size),
      steps: {
        undo: undoDepth(editor.state) > 0,
        redo: redoDepth(editor.state) > 0,
      },
    });
  }

  /** Puts `right` in place of the word spelled wrong. */
  function correct(right: string) {
    const editor = view();
    const { misspelled } = target;
    if (editor === null || misspelled === null) return;
    const { from, to, text } = misspelled.word;
    // The note changed under the menu: nothing is written.
    if (editor.state.sliceDoc(from, to) !== text) return;
    editor.dispatch({
      changes: { from, to, insert: right },
      selection: { anchor: from + right.length },
      userEvent: "input.correct",
    });
  }

  function onOpenChange(open: boolean) {
    // The menu takes the focus: the text stays as it was while it had
    // it, the selection and the Markdown under the cursor in sight.
    // Let go when the text has the focus back (`heldSelection`): let
    // go before, live preview would hide the Markdown for a moment.
    const editor = view();
    if (editor === null || !open) return;
    holdSelection(editor, focused.current && !readOnly);
  }

  function onOpenChangeComplete(open: boolean) {
    // The focus went elsewhere, as to what was clicked to close it.
    // In a later task: base-ui gives the focus back after this, in a
    // microtask, and the text would be let go before it has it.
    const editor = view();
    if (open) return;
    if (editor === null) {
      releaseDrawnTable();
      return;
    }
    const { emoji, link, rename, extract } = pending.current;
    pending.current = {
      emoji: false,
      link: null,
      rename: null,
      extract: false,
    };
    setTimeout(() => {
      // After base-ui gave the focus back, to a table maybe.
      releaseDrawnTable();
      if (!editor.hasFocus) holdSelection(editor, false);
      // With the focus back in the text: the picker takes it from
      // there, and gives it back there.
      if (emoji) openEmojiPicker(editor);
      if (link !== null) addLink(editor, link);
      // With the focus back: the editor of the new path takes it.
      if (rename !== null) title?.rename(rename);
      if (extract) onExtract?.();
    }, 0);
  }

  /** The selected text, the ranges on lines of their own. */
  function selectedText(editor: EditorView): string {
    const { state } = editor;
    return state.selection.ranges
      .filter((r) => !r.empty)
      .map((r) => state.sliceDoc(r.from, r.to))
      .join(state.lineBreak);
  }

  function copy(cut: boolean) {
    const editor = view();
    if (editor === null) return;
    const text = selectedText(editor);
    if (text === "") return;
    clipboard.writeText(text).then(
      () => {
        if (!cut) return;
        editor.dispatch(editor.state.replaceSelection(""), {
          userEvent: "delete.cut",
          scrollIntoView: true,
        });
      },
      (reason: unknown) => log.error("Could not copy to the clipboard", reason),
    );
  }

  function copyText(text: string) {
    clipboard
      .writeText(text)
      .catch((reason: unknown) =>
        log.error("Could not copy to the clipboard", reason),
      );
  }

  function paste() {
    const editor = view();
    if (editor === null) return;
    void clipboard.readText().then((text) => {
      if (text === "") return;
      // As the keys paste it: no second marker in a list item.
      const pasted = pasteIntoListItem(text, editor.state);
      editor.dispatch(editor.state.replaceSelection(pasted), {
        userEvent: "input.paste",
        scrollIntoView: true,
      });
    });
  }

  /** Runs an editor command, as undo or redo. */
  function run(command: (target: EditorView) => boolean) {
    const editor = view();
    if (editor !== null) command(editor);
  }

  function editTable(action: TableAction) {
    const editor = view();
    const { table } = target;
    if (editor === null || table === null) return;
    const { span } = table;
    const changes = tableChange(editor.state, span, action);
    if (changes === null) return;
    editor.dispatch({ changes, userEvent: "input" });
    // The selected cells go where they were moved.
    const after = spanAfter(span, action);
    selectDrawnSpan(editor, after && { ...after, from: span.from }, span.from);
  }

  /** Sets the side of the image the text goes round, or none. */
  function floatImage(float: ImageFloat | null) {
    const editor = view();
    const { image } = target;
    if (editor === null || image === null) return;
    const { altFrom, altTo, alt } = image;
    // The note changed under the menu: nothing is written.
    if (editor.state.sliceDoc(altFrom, altTo) !== alt) return;
    const next = withImageFloat(alt, float);
    editor.dispatch({
      changes: { from: altFrom, to: altTo, insert: next },
      userEvent: "input",
    });
    // The menu stays open, as for the width: another side can be picked
    // at once, over the alt text as it is now.
    setTarget((now) => ({
      ...now,
      image: { altFrom, altTo: altFrom + next.length, alt: next },
    }));
  }

  /** Puts the name of the note in place of the text of the heading. */
  function headingFromName() {
    const editor = view();
    const { heading } = target;
    if (editor === null || heading === null || title === undefined) return;
    const { textFrom, textTo } = heading;
    // The note changed under the menu: nothing is written.
    const now = firstHeading(editor.state);
    if (now?.textFrom !== textFrom || now.textTo !== textTo) return;
    editor.dispatch({
      changes: { from: textFrom, to: textTo, insert: title.name },
      userEvent: "input",
    });
  }

  /** Ticks every task of the list it was opened in, or unticks them. */
  function markAllTasks(done: boolean) {
    const editor = view();
    const { tasks } = target;
    if (editor === null || tasks === null) return;
    const changes = markTasks(editor.state, tasks.from, tasks.to, done);
    if (changes.length > 0) editor.dispatch({ changes, userEvent: "input" });
  }

  /** Makes the list it was opened in, nested ones too, of `kind`. */
  function setListKind(kind: ListKind) {
    const editor = view();
    const { list } = target;
    if (editor === null || list === null) return;
    const { state } = editor;
    const changes = state.changes(changeListKind(state, list.from, kind));
    if (changes.empty) return;
    editor.dispatch({
      changes,
      // After a box put in where the cursor is, not before it.
      selection: state.selection.map(changes, 1),
      userEvent: "input",
    });
  }

  function selectAll() {
    const editor = view();
    // In the properties block: its field alone.
    if (editor === null || selectText(editor)) return;
    editor.dispatch({
      selection: EditorSelection.range(0, editor.state.doc.length),
    });
  }

  return {
    target,
    onContextMenuCapture,
    onOpenChange,
    onOpenChangeComplete,
    copy,
    copyText,
    correct,
    paste,
    run,
    editTable,
    floatImage,
    headingFromName,
    markAllTasks,
    setListKind,
    selectAll,
    /** Opens the emoji picker once the menu is shut. */
    laterEmoji: () => {
      pending.current.emoji = true;
    },
    /** Puts a link in once the menu is shut. */
    laterLink: (kind: "note" | "web") => {
      pending.current.link = kind;
    },
    /** Moves the selected text to another note once the menu is shut. */
    laterExtract: () => {
      pending.current.extract = true;
    },
    /** Renames the note once the menu is shut. */
    laterRename: (name: string) => {
      pending.current.rename = name;
    },
  };
}

/** The menu of a note, as `useEditorMenu` gives it. */
export type EditorMenu = ReturnType<typeof useEditorMenu>;

/**
 * Puts a link in at the selection, as "Add link" and "Add external link"
 * of the menu, in Obsidian's way: to a note, "[[text]]", the suggestions
 * of the notes opened when there is a name to type; or to the web,
 * "[text](|)".
 */
function addLink(editor: EditorView, kind: "note" | "web"): void {
  const spec = (kind === "note" ? insertWikiLink : insertLink)(editor.state);
  if (spec === null) return;
  const empty = editor.state.selection.main.empty;
  editor.dispatch(spec);
  if (kind === "note" && empty) startCompletion(editor);
}

/** The table of the menu: its span, what can be done there, its keys. */
function menuTable(
  header: string,
  span: TableSpan,
  size: { rows: number; columns: number },
): MenuTable {
  const key = tableKey(header);
  return {
    span,
    actions: tableActions(span, size),
    key,
    columns: columnKeys(key, header).slice(span.left, span.right + 1),
  };
}
