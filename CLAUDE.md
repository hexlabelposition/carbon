# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Carbon is a local-first Markdown notes app (an Obsidian alternative) built with Tauri 2, React and a pure TypeScript core. Linux is the primary platform, Windows is supported. `ARCHITECTURE.md` is the detailed design (with ADR-NNN decisions). There is no backlog in the repository: tasks and ideas are planned in the author's own Carbon vault, and what each release brought is in GitHub Releases. Older commits and code comments refer to C-NNN task ids and milestones M0–M6 of the former backlog: look one up with `git show 1b7fb71:BACKLOG.md`.

## Reading ARCHITECTURE.md

ARCHITECTURE.md is large (about 70 KB). Don't read it whole: find the section you need with `grep -n '^##' ARCHITECTURE.md` and read only that range. This file already covers what most tasks need. Sections:

- §1 Goals and constraints (performance budgets)
- §2 High-level overview, §3 Repository layout
- §4 Data model: vault on disk, Markdown flavor, index schema, note identity and link resolution
- §5 Core modules: platform, vault, parser, index, links, search, tags, config
- §6 Public API and events (`Vault` and its events)
- §7 Tauri usage (plugins, custom commands, capabilities)
- §8 UI: structure, shells, threads, editor, graph
- §9 Key flows: open vault, edit and save, external change, rename
- §10 Cross-platform, security, privacy, known limitations
- §11 Testing and quality
- §12 Decision log (ADR-NNN), §13 Open questions

## Commands

Bun is the package manager and test runner (Node.js is still needed for tsc, ESLint and Vite).

```bash
bun install
bun tauri dev                 # run the app (Vite dev server on port 1420)
bun test                      # all core tests
bun test packages/core/test/search.test.ts   # one file
bun test -t "pattern"         # tests whose name matches
bun run typecheck             # app, scripts, e2e and every workspace package
bun run lint                  # ESLint (lint:fix to fix)
bun run format:check          # Prettier (format to write)
bun run e2e                   # end-to-end tests in the real app, Linux only
bun gen:vault                 # generate a large vault for benchmarks
bun bench                     # core benchmarks
bun run release               # bump the version, signed tag, push (scripts/release.ts)
```

CI runs typecheck, lint, format:check and `bun test`; run them all before considering a change done.

`bun run e2e` (`scripts/e2e.ts`) starts Vite if needed, builds the debug app with cargo, and runs `tauri-driver` with an isolated profile in a temp folder against `test/fixtures/test-vault`, so the user's vaults and settings are never touched. It needs `tauri-driver` and WebKitWebDriver.

## Architecture

Three layers, with two hard rules:

1. **`packages/core` (`@carbon/core`) never imports React or `@tauri-apps/*`.** It receives a `Platform` object (interfaces in `packages/core/src/platform/`: `FileSystem`, `Watcher`, `SqlDatabases`, `Trash`, `SettingsStore`, optional `NoteParser`) and touches the outside world only through it.
2. **UI code never calls Tauri APIs directly.** It goes through the core. The Tauri implementations of the platform interfaces live in `src/platform/`.

This is why the core is fully testable with `bun test`: `packages/core/test/fakes/` provides an in-memory platform (file system, watcher, trash, settings, and SQLite via Bun's in-memory database).

### Core

- `Vault.open(path, platform)` returns the single object the UI talks to: `vault.notes`, `folders`, `attachments`, `links`, `search`, `tags`, `properties`, `graph`, `bookmarks`, `trash`, `history`, plus events (`changed`, `tree`, `conflict`, `rewritten`, `index:progress|ready|updated`, ...). See ARCHITECTURE.md §6.
- **Files are the source of truth; the SQLite index is a cache.** On a schema version mismatch it is deleted and rebuilt, so there are no migrations. All SQL lives in the core behind `IndexStore` (`index/index-store.ts`); the platform only executes statements.
- Writes are atomic (temp file + rename) and guarded by a content hash: `notes.write(path, content, baseHash)` rejects if the file changed on disk, which drives the editor's conflict flow. The vault ignores its own writes in watcher events (`vault/own-changes.ts`).
- The parser is built on Lezer Markdown with Carbon extensions for wiki links and tags, and is the **same grammar the CodeMirror editor uses** (`noteMarkdown` lists the extensions for both), so highlighting and indexing always agree. It has no DOM access and runs in a Web Worker during the startup scan. `packages/core/test/corpus/` is a shared sample corpus.
- Renaming a note rewrites links to it; renaming a tag rewrites inline tags (via the grammar) and frontmatter `tags`.
- Vault-local data lives in `.carbon/` inside the vault: `trash/`, `drafts/`, `bookmarks.json`, `config.json`.
- The history of notes (`history/note-history.ts`, ADR-037) is a SQLite database outside the vault, in the app data directory by the vault id: every `notes.write` passes it the text before and after; edits within a few minutes gather into one version, old ones are thinned out. The app shows it in the right panel (`features/history/`), a version as a `@codemirror/merge` diff laid over the note.
- Full-text search uses SQLite FTS5; the quick switcher uses fuzzysort over the in-memory tree, so it works before the index is ready.

### App (`src/`)

Three layers over shared helpers, each importing only from those below it (ESLint checks it; ARCHITECTURE.md §8 "Layers of the app"): `shells/` → `features/` → `ui/` → `lib/`.

- `lib/`: shared helpers with tests, no app knowledge: `signal.ts` (`createSignal`/`useSignal` for the state of a module, in place of a set of listeners of its own), `storage.ts` (localStorage that may be missing), `paths.ts` (vault-relative paths: `parentOf`, `nameOf`, `titleOf`, `folderLabel`, `isWithin`...), `numbers.ts` (`clamp`), `guards.ts` (`isRecord`), `motion.ts`. A helper written a second time moves here.

- `ui/`: base components, no feature logic. Every icon is a component in `ui/icons/` (`<CloseIcon className="size-5" />`, new ones with `createIcon` in the file of their group); never draw an `<svg>` inline. Menus are built from `ui/menu/` (`MenuPanel`, `MenuItem`, `MenuItemBody`, `MenuToggle`, `MenuSubmenu`, `MenuRadioGroup`...), dialogs from `ui/dialog/` (`AppDialog`, `DialogHeader`, `QuestionDialog`), buttons from `IconButton`, `TopRowButton` and `button-styles.ts`; also `Tooltip`, `ScrollArea`, `ErrorBanner`, `Shortcut`, `controls.tsx`. Look here before writing markup; `ui/` may import only `features/i18n`.
- `features/<name>/`: feature logic (hooks, state) and components, shared across form factors. Large features are split into subfolders (`editor/header`, `editor/context-menu`, `settings/groups`...); what two features share goes in a feature of its own (`facets/`: the tags and properties panels); keep a component file to one main component, its logic in a `use-*.ts` hook, and logic that needs no React in a plain module with a test (`tree-rows.ts`, `layout-tree.ts`, `graph-highlight.ts`).
- `shells/desktop/`: arranges panels and navigation, in folders by part of the window (`top-row/`, `toolbar/`, `sidebar/`, `note-area/`, `right-panel/`, `panels/`, `guards/`); it is the only shell. Keep feature logic out of layout components and don't rely on hover as the only way to do something.
- `workers/`: the parse worker (startup indexing), the spelling worker and the graph layout worker (d3-force; rendering uses sigma/canvas).
- Tabs and panes: `features/workspace/workspace-state.ts` is a row of tabs, each a tree of splits (`row`/`column`, `layout-tree.ts`) of panes, a pane one note with its own history, with a reducer and tests; `workspace-parse.ts` reads it back from storage. One `TabBar` at the top of the window; `shells/desktop/note-area/SplitLayout.tsx` draws every pane of the shown tab as a direct child at the place the tree gives it (so a split never remounts an editor); the bar above a note is its pane's, dragged to move the pane. `TabBar.tsx` and `PaneDropZone.tsx` take dragged tabs and panes (`workspace-drag.ts`). The tabs are remembered per vault in localStorage (`workspace-store.ts`). A note may be open in several panes: its editors share `editor/note-session.ts` (one read, one autosave, edits passed between editors as remote changes).
- Editor: CodeMirror 6 with live preview implemented as decorations (`features/editor/live-preview*.ts`); the document on disk is always plain Markdown. See the editor map below.
- UI text is translated: add every string to both `features/i18n/en.ts` and `features/i18n/ru.ts`.
- `src/dev/`: the dev tools, a dialog in dev builds only.
- `features/composer/`: moving the selected text to another note and merging two notes (`use-note-composer.ts` over `vault.composer`), the note picked from a list as of the quick switcher (`use-note-picker.ts`).
- `features/media/`: files that are not notes: `media-file.ts` (which are shown, and how), `FileView.tsx` (a tab: `PdfView`, `PlayerView`, or `ImageView` of `features/image/`), `pdf/` (`pdf-viewer.ts` over pdf.js, loaded on first use). The editor draws them for `![[file.pdf]]` in `live-preview/embed-file.ts`.
- `features/sandbox/`: the sandbox, opened with `session.openSandbox()` from the blue card of the start screen (`StartScreen.tsx`) and the vault dialog; while it is open, a flask in the top row (`SandboxButton.tsx`) resets or leaves it, sample notes in `vault/en/` and `vault/ru/` (by the UI language), copied afresh into the app cache each time it opens. Keep both languages in step.

### Editor map (`src/features/editor/`)

The biggest feature (about 190 KB), in folders by what they are about. Open only the files the task touches:

- Root: `NoteEditor.tsx` (one open note: header, editor, stats bar, conflict dialog, image viewer), `note-session.ts` (loading, autosave and the `baseHash` conflict flow, shared by every editor of a note; `use-note-document.ts` is its hook), `use-steady-panes.ts` over `prepare-note.ts` (the note shown stays until the one that comes can be drawn whole), `MarkdownEditor.tsx` (the React component of CodeMirror) with `editor-setup.ts` (the extensions in their order, keymaps, the hosts, live preview and source mode), `use-editor-compartments.ts` (options switched in place) and `editor-text.ts`, `ConflictDialog.tsx`, and shared helpers: `find-replace.ts` (with `find-panel.ts`, `find-matches.ts`), `widget-dom.ts` (DOM of panels and widgets), `outline.ts`, `note-key.ts` (the React key of a note's editor: renamed in it, the note keeps the same editor), `editor-theme.ts` (text sizes), `layout-keys.ts` (shortcuts on non-Latin layouts), `glide.ts` (smooth scroll), `line-numbers.ts` (numbers of the lines as shown, a wrapped line counts as many), `held-selection.ts`, `multi-cursor.ts` (several cursors and rectangles; `use-cursor-commands.ts`), `clipboard.ts`, `use-wheel-text-size.ts`.
- `header/`: the bar above a note: `NoteHeader.tsx`, `NoteNameField.tsx`, `NoteTitleField.tsx` + `use-note-title.ts` (rename), `heading-name.ts` (the name follows the first heading, a setting, off by default; the menu on the heading does it once either way), `use-note-mode.ts` + `NoteModeMenu.tsx` (live, source, reading), `bar-parts.ts` + `BarPartsMenu.tsx` (which parts of a bar show), `NoteMoreMenu.tsx` + `use-delete-note.ts` (the menu of more at the end of the bar: export, move to trash). `stats/`: `note-stats.ts`, `NoteStatsBar.tsx`, `SaveIndicator.tsx`.
- `context-menu/`: the menu of the right button: `use-editor-menu.ts` (what it was opened on, what its items do), `TargetItems.tsx` (heading, web link, image, table, code), `EditItems.tsx`, `NoteLookItems.tsx`, `PaneItems.tsx` (split, move to a new tab, close the pane or the tab), `EditorContextMenu.tsx` putting them together.
- `live-preview/`: `live-preview.ts` (inline marks, headings, lists, tasks, wiki links; `live-preview-widgets.ts`, `live-preview-theme.ts`), `-frontmatter` (properties block and editor, over `frontmatter-widget.ts`, `frontmatter-source.ts`, `frontmatter-theme.ts`, `frontmatter-state.ts`) + `frontmatter-range.ts` + `yaml-highlight.ts`, `-callout`, `-comment`, `-embed` (`![[Note]]` drawn in place, over `embed-lines.ts` and `embed-widget.ts`; `embed-file.ts` for `![[file.pdf]]`, audio, video and images), `-footnote` (numbers in place of `[^1]`, `^[…]` and `[^1]:`, a click goes between them) + `footnote-hover.ts`, `list-guides.ts` (lines along nested lists), `list-hanging-indent.ts` (a wrapped list item goes on under its text).
- `math/`: `live-preview-math.ts` (formulas, `$…$` and `$$…$$`) over `math-render.ts` (KaTeX, loaded on first use). `diagrams/`: `live-preview-diagram.ts` (code blocks of `mermaid`) over `diagram-source.ts` and `diagram-render.ts` (Mermaid, loaded on first use); both draw their blocks through `live-preview/drawn-blocks.ts`. `folding/`: `folding.ts` (headings and lists: arrows, what is remembered by note) over `foldable.ts` (what folds), `callout-folds.ts` (`[!note]-`), `use-fold-commands.ts` (palette). `export/`: `paper.ts` (the note drawn whole, in the light theme, and given to the print dialog; its styles are `.cb-paper` in `index.css`), `use-export-pdf.ts` (menu and palette). `spelling/`: `spelling.ts` (the wavy lines) over `spell-marks.ts` (how they come in and go out), `spell-words.ts` (which words are checked) and `spell-checker.ts` (what is known of them, asked of `workers/spell-worker.ts`: Hunspell with the dictionaries of the app); a module, off until turned on, its options and the words of the user are in `features/spelling/`. `code/`: `live-preview-code.ts` (code blocks: the file and, at the right, the language badge in place of the fence, highlighted and diff lines), `code-block.ts` (what the fence says), `code-languages.ts` (the language to highlight with), `code-at.ts`. `table/`: `live-preview-table.ts` (decorations) over `drawn-table.ts` (the drawn table, its cell editors and selection), `table-handles.ts` (handles around it that move rows and columns, buttons that add them; `table-drag.ts`), `table-selection-frame.ts`, `table-cells.ts`, `table-model.ts`, `table-places.ts`; `source-table.ts`, `table-edit.ts`, `wide-tables.ts`. `images/`: `live-preview-image.ts` (decorations) over `image-widgets.ts`, `image-reveal.ts`, `image-sizes.ts`, `image-host.ts`; `image-input.ts` (paste, drop), `use-note-images.ts`, `ImageViewer.tsx`, `image-layout.ts`, `web-images.ts`.
- `links/`: `wiki-link.ts` (labels), `link-completion.ts` (`[[` suggestions), `link-follow.ts` (Ctrl+click), `link-preview.ts` (hover), `reading-view.ts` (a read-only editor that shows another note, for both), `missing-links.ts` (links to notes that don't exist), `use-note-links.ts`, `web-link.ts`, tags: `tag-completion.ts`, `use-note-tags.ts`.
- `formatting/`: the commands as CodeMirror changes, `inline-marks.ts` (bold, italic, code, sub/superscript, clear), `insert-links.ts` (links, `insertFootnote`), `comments.ts`, `block-format.ts` (headings, lists, quotes, code blocks), over the shared helpers of `formatting.ts`; `FormatBar.tsx` (the bar floating at the bottom of the note, shown by a button beside the mode menu) with `format-buttons.ts`, `FormatBarMenu.tsx`, `HeadingMenu.tsx`; `use-insert-footnote.ts` (palette); `format-note.ts` + `use-format-note.ts`: the button, command and shortcut that tidy up the layout of the note, a module that can be turned off with its settings in `features/formatter/` (Ctrl+S, and which rules are on: `FormatRules`) (`formatNote` in the core: no blank lines at the start, one below the frontmatter (the editor hides it), one blank line between any two blocks and around images, at most one inside a block such as a list, code and block comments left as they are, spaces around `%%` comments in a line, nested lists one indent in from their item, as Tab puts it, one line break at the end); `list-continue.ts`, `list-paste.ts`, `markdown-completion.ts`.

### Tauri (`src-tauri/`)

Mostly official plugins (fs, sql, dialog, opener, updater, process, log, clipboard-manager). Custom Rust is kept to a few small commands in `src-tauri/src/lib.rs`: `move_to_trash`, `import_file`, `list_notes`, `sql_batch`, `list_fonts` (the font families of the system, for the font settings). Besides them, on Linux the GTK window tells the page that the pointer left it (event `pointer-left-window`), which WebKitGTK does not on Wayland; `ui/pointer-outside.ts` then sets `data-pointer-outside` on `<html>`, which turns the `hover:` variant off (`index.css`), and shuts tooltips. The project constraint is "no custom Rust beyond that"; prefer solving things in TypeScript.

### Performance budgets

ARCHITECTURE.md §1 sets targets for a 10k-note vault (e.g. reindex after save < 50 ms, search < 50 ms, quick switcher < 16 ms, no dropped frames while typing). Keep heavy work off the UI thread.
