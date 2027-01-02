import type { SplitDirection } from "../workspace/workspace";
import { EditorState, Transaction, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { shortcutLetter } from "../workspace/shortcut-letter";
import { EditorContextMenu } from "./context-menu/EditorContextMenu";
import { noteTextStats, textStats, type NoteStats } from "./stats/note-stats";
import { openReplace } from "./find-replace";
import { isMac, keys, useCommands } from "../commands/commands";
import { openSearchPanel } from "@codemirror/search";
import { inlineTitlePreference } from "../settings/note-style";
import { type ImageHost } from "./images/image-host";
import { type LinkHost } from "./links/link-completion";
import { type TagHost } from "./links/tag-completion";
import { useOpenWebLink } from "./links/web-link";
import { toggleComment } from "./formatting/comments";
import { useT } from "../i18n/i18n";
import { addProperty } from "./live-preview/live-preview-frontmatter";
import { outlineOf, revealHeading, type OutlineLink } from "./outline";
import { noteExtensions, type EditorLatest } from "./editor-setup";
import { useEditorCompartments } from "./use-editor-compartments";
import { rememberFolds, restoreFolds } from "./folding/folding";
import { showText } from "./editor-text";

interface MarkdownEditorProps {
  /**
   * The text to show. The editor owns the text while the user types; it
   * takes `text` again only when `revision` changes, which is how a note
   * that changed on disk is shown. To edit another note, mount a new
   * editor (give it another `key`).
   */
  text: string;
  revision: number;
  /** What is being edited, for screen readers. */
  label: string;
  /**
   * The path of the note, to remember which of its tables are wide. A new
   * one is the same note renamed: the editor goes on as it is.
   */
  notePath?: string;
  /** Called with the whole text after every edit the user makes. */
  onChange?: (text: string) => void;
  /**
   * Connects the editor to the other editors of the note, in other panes:
   * the whole text after each edit made in one of them is shown here as
   * it is, not as an edit of this editor, to save or to undo. Returns how
   * to disconnect.
   */
  peers?: (apply: (text: string) => void) => () => void;
  /** Called when the user asks to save: Ctrl+S, or Cmd+S on a Mac. */
  onSave?: () => void;
  /** Shows the images of the note and saves pasted and dropped ones. */
  images?: ImageHost;
  /** Shows the raw Markdown: no live preview, every mark visible. */
  sourceMode?: boolean;
  /** Shows the note to read: no cursor, no typing; tasks can be ticked. */
  readOnly?: boolean;
  /**
   * Receives the headings of the note and lets them be gone to. Given
   * later, or given again, it is told the headings at once: an editor in
   * a pane that becomes active takes the outline over.
   */
  outline?: OutlineLink;
  /** Suggests notes to link to after "[[", and follows links. */
  links?: LinkHost;
  /** Suggests tags while one is typed; without it, none are. */
  tags?: TagHost;
  /**
   * Told how long the note is and what is selected: at once, then as the
   * selection changes, and a moment after the text changes.
   */
  onStats?: (stats: NoteStats) => void;
  /**
   * A place to go to: the cursor moves to offset `at` and the editor
   * scrolls it into view. A new `id` goes there again.
   */
  reveal?: { at: number; id: number } | null;
  /**
   * The editor the user works in: it offers its commands, such as "Find
   * in note", in the command palette.
   */
  active?: boolean;
  /** Told of the CodeMirror view once it is made, and `null` as it goes. */
  onView?: (view: EditorView | null) => void;
  /** Closes the tab of the note: "Close tab" in the menu, when given. */
  onCloseTab?: () => void;
  /** Opens the note in a new pane: "Split right" and "Split down" in the menu. */
  onSplit?: (direction: SplitDirection) => void;
  /** Closes the pane of the note: "Close pane" in the menu, when given. */
  onClosePane?: () => void;
  /** Takes the note out to a tab of its own: in the menu, when given. */
  onMoveToNewTab?: () => void;
  /**
   * The name of the note, and how to rename it: the first heading offers
   * to take the name or give it in the menu, and the name follows the
   * heading if the settings say so (`headingNameSync`).
   */
  title?: NoteName;
  /** Moves the selected text to another note: in the menu, when given. */
  onExtract?: () => void;
}

/** The name of a note, for its first heading to follow or be followed. */
export interface NoteName {
  /** Its file name, without `.md`. */
  name: string;
  rename(name: string): void;
}

/** How long typing must stop before the whole note is counted again. */
const STATS_DELAY_MS = 200;

/** A CodeMirror 6 editor for one Markdown text. */
export function MarkdownEditor({
  text,
  revision,
  label,
  notePath,
  onChange,
  peers,
  onSave,
  images,
  sourceMode = false,
  readOnly = false,
  outline,
  links,
  tags,
  reveal = null,
  active = false,
  onStats,
  onView,
  onCloseTab,
  onSplit,
  onClosePane,
  onMoveToNewTab,
  title,
  onExtract,
}: MarkdownEditorProps) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  /** How web links and email addresses open, from the app. */
  const openWebLink = useOpenWebLink();
  const compartments = useEditorCompartments(editor, {
    sourceMode,
    readOnly,
    notePath,
  });
  // The latest values, so new ones do not rebuild the editor.
  const latest = useRef<EditorLatest>({
    text,
    label,
    notePath,
    onChange,
    onSave,
    images,
    sourceMode,
    readOnly,
    outline,
    links,
    tags,
    onStats,
    openWebLink,
    title,
  });
  useEffect(() => {
    latest.current = {
      text,
      label,
      notePath,
      onChange,
      onSave,
      images,
      sourceMode,
      readOnly,
      outline,
      links,
      tags,
      onStats,
      openWebLink,
      title,
    };
  }, [
    text,
    label,
    notePath,
    onChange,
    onSave,
    images,
    sourceMode,
    readOnly,
    outline,
    links,
    tags,
    onStats,
    openWebLink,
    title,
  ]);

  // The latest `onView`, so a new one does not rebuild the editor.
  const latestView = useRef(onView);
  useEffect(() => {
    latestView.current = onView;
  }, [onView]);

  // Before the first paint, so a note never shows as an empty area first.
  useLayoutEffect(() => {
    if (host.current === null) return;
    // The whole text is counted a moment after typing stops, not on every
    // key: a long note would slow typing down. A selection is counted at
    // once, it is short.
    let counted = noteTextStats(latest.current.text);
    let counting: ReturnType<typeof setTimeout> | undefined;
    const report = (state: EditorState) => {
      const { from, to, empty } = state.selection.main;
      latest.current.onStats?.({
        text: counted,
        selection: empty ? null : textStats(state.sliceDoc(from, to)),
      });
    };
    const extensions: Extension = [
      ...noteExtensions(latest, compartments),
      EditorView.updateListener.of((update) => {
        // Text that came from disk is not an edit to save.
        const fromDisk = update.transactions.some((transaction) =>
          transaction.annotation(Transaction.remote),
        );
        if (update.docChanged && !fromDisk) {
          latest.current.onChange?.(update.state.doc.toString());
        }
        if (update.docChanged) {
          clearTimeout(counting);
          counting = setTimeout(() => {
            const text = view.state.doc.toString();
            counted = noteTextStats(text);
            report(view.state);
          }, STATS_DELAY_MS);
        }
        if (update.selectionSet) report(update.state);
      }),
    ];
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({ doc: latest.current.text, extensions }),
    });
    restoreFolds(view, latest.current.notePath);
    editor.current = view;
    report(view.state);
    latestView.current?.(view);
    return () => {
      clearTimeout(counting);
      editor.current = null;
      latestView.current?.(null);
      view.destroy();
    };
  }, [compartments]);

  // Renamed: what is folded is remembered by the new path from now on.
  const foldsPath = useRef(notePath);
  useEffect(() => {
    if (foldsPath.current === notePath) return;
    foldsPath.current = notePath;
    const view = editor.current;
    if (view !== null && notePath !== undefined) {
      rememberFolds(view.state, notePath);
    }
  }, [notePath]);

  useCommands(
    useMemo(() => {
      if (!active) return [];
      return [
        {
          id: "editor.find",
          title: t("find.label"),
          shortcut: keys("Mod+F"),
          run: () => {
            if (editor.current !== null) openSearchPanel(editor.current);
          },
        },
        {
          id: "editor.addProperty",
          title: t("editor.addProperty"),
          run: () => {
            const view = editor.current;
            // The block that takes it is drawn only in live preview.
            if (view === null || latest.current.sourceMode) return;
            if (latest.current.readOnly) return;
            addProperty(view);
          },
        },
        {
          id: "editor.replace",
          title: t("editor.replaceInNote"),
          shortcut: keys("Mod+H"),
          run: () => {
            if (editor.current !== null) openReplace(editor.current);
          },
        },
      ];
    }, [t, active]),
  );

  // After the editor is made: the outline it is given hears of the note.
  useEffect(() => {
    const view = editor.current;
    if (view === null || outline === undefined) return;
    const { headings, current } = outlineOf(view.state);
    outline.headings(headings);
    outline.current(current);
    return outline.connect((index) =>
      // Whether the name of the note is shown above the text now.
      revealHeading(view, index, inlineTitlePreference.get()),
    );
  }, [outline]);

  // The note around the editor holds the focus, as when it was just
  // opened or is read: the keymap of the editor does not see the keys
  // there, so find and replace are opened from here.
  useEffect(() => {
    if (!active) return;
    function onKeyDown(event: KeyboardEvent) {
      const view = editor.current;
      if (view === null || event.defaultPrevented) return;
      // Ctrl, or Cmd on a Mac, alone: as the keymap of the editor.
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (!mod || event.altKey || event.shiftKey) return;
      // Only around the editor: in the text, its keymap does it.
      const target = event.target;
      if (!(target instanceof Node) || !target.contains(view.dom)) return;
      const letter = shortcutLetter(event);
      if (letter === "f") openSearchPanel(view);
      else if (letter === "h" && !latest.current.readOnly) openReplace(view);
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);

  // Ctrl+/ comments out, by the place of the key, as the shortcuts of the
  // app: on a Russian layout it types ".", and WebKitGTK hands such a
  // press over to the emoji chooser of GTK and CodeMirror never gets it.
  // Taken on the way down, before anything else sees it.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const view = editor.current;
      if (view === null || !view.hasFocus || event.code !== "Slash") return;
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (!mod || event.altKey || event.shiftKey) return;
      const spec = toggleComment(view.state);
      if (spec !== null) view.dispatch(spec);
      event.preventDefault();
      event.stopPropagation();
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // After the editor is made, so a note opened at a place goes there.
  useEffect(() => {
    const view = editor.current;
    if (view === null || reveal === null) return;
    // The offset may come from an older version of the text.
    const at = Math.min(reveal.at, view.state.doc.length);
    // Focused first, as for a heading of the outline (`revealHeading`):
    // the cursor is placed by the text with the Markdown under it shown.
    view.focus();
    view.dispatch({
      selection: { anchor: at },
      effects: EditorView.scrollIntoView(at, { y: "center" }),
    });
  }, [reveal]);

  // A new revision: show `text` in place of what the editor holds.
  useEffect(() => {
    const view = editor.current;
    if (view !== null) showText(view, text);
  }, [text, revision]);

  // An edit in another editor of the note: shown here as it is.
  useEffect(() => {
    if (peers === undefined) return;
    return peers((next) => {
      const view = editor.current;
      if (view !== null) showText(view, next);
    });
  }, [peers]);

  // Fills the space below the note name, and grows with a longer text.
  return (
    <EditorContextMenu
      view={() => editor.current}
      readOnly={readOnly}
      notePath={notePath}
      onCloseTab={onCloseTab}
      onSplit={onSplit}
      onClosePane={onClosePane}
      onMoveToNewTab={onMoveToNewTab}
      title={title}
      onExtract={onExtract}
    >
      <div ref={host} className="flex flex-1 flex-col" />
    </EditorContextMenu>
  );
}
