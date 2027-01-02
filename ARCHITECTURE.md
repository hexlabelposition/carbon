# Architecture

This document describes how Carbon is built and why. It is a living document: decisions are recorded in the [decision log](#12-decision-log) and open points in [open questions](#13-open-questions).

## 1. Goals and constraints

**Goals**

- Feel instant on vaults with 10,000+ notes.
- Notes are plain Markdown files. The app adds no lock-in.
- One codebase for every platform. Linux comes first, then Windows. Android, macOS and iOS must stay possible without a rewrite.
- Simple to use without plugins.

**Constraints**

- No Electron.
- TypeScript only for now. No custom Rust code.
- Solo developer: prefer boring, well-documented tools and a small surface area.
- The core must not depend on React or Tauri, so it can be tested alone and the shell can be replaced later.

**Performance budgets (targets to validate with benchmarks, 10k-note vault)**

| Metric                                         | Target                              |
| ---------------------------------------------- | ----------------------------------- |
| App start to interactive (index already built) | < 1 s: window shown, vault opened   |
| First full index                               | < 10 s                              |
| Reindex after saving one note                  | < 50 ms                             |
| Full-text search response                      | < 50 ms                             |
| Quick switcher response                        | < 16 ms                             |
| Typing                                         | no dropped frames (16 ms per frame) |
| Idle memory, PSS                               | < 400 MB in all                     |
| Idle memory added by the vault                 | < 100 MB over the empty app         |

These numbers started as guesses. The two M0 measurements (file read speed and index write speed) and the C-602 measurements of the app are in [section 7](#7-tauri-usage). Memory was < 250 MB until C-602, which found the empty app at 333 MB: WebKitGTK and Tauri alone, which Carbon does not control. So the budget is split into the whole, which leaves room for a heavier WebView, and what a vault adds, which is Carbon's to keep down.

## 2. High-level overview

```mermaid
flowchart TB
  subgraph UI["UI: React + Tailwind CSS"]
    Editor["Editor (CodeMirror 6)"]
    Panels["File tree, backlinks, search, tags, graph"]
  end
  subgraph Core["@carbon/core: plain TypeScript, no React, no Tauri"]
    Vault["vault: notes, tree, external changes"]
    Parser["parser: links, tags, frontmatter, headings"]
    Index["index: indexer and queries"]
    Links["links: resolution, backlinks, graph"]
    Search["search: full text, fuzzy titles"]
    Ports["platform interfaces: FileSystem, Watcher, SqlDatabases"]
  end
  subgraph Platform["Platform adapters (src/platform)"]
    TauriFS["Tauri fs plugin"]
    TauriSQL["Tauri sql plugin (SQLite)"]
  end
  FS[("Vault folder: .md files")]
  DB[("Index cache: SQLite")]
  UI --> Core
  Ports --> Platform
  TauriFS <--> FS
  TauriSQL <--> DB
```

Everything runs inside the Tauri WebView. Tauri itself is used as a thin native layer through its official plugins.

| Layer             | Responsibility                                        | Knows about                      |
| ----------------- | ----------------------------------------------------- | -------------------------------- |
| UI                | Rendering, editor state, user interaction             | The public API of `@carbon/core` |
| Core              | Everything about notes: parsing, index, links, search | Only its own platform interfaces |
| Platform adapters | Implement the interfaces with Tauri plugins           | Tauri APIs                       |
| Tauri shell       | Window, native file access, SQLite                    | Nothing in Carbon                |

Two rules:

1. **The core never imports React or `@tauri-apps/*`.** It asks for a `Platform` object and uses only that.
2. **UI components never call Tauri APIs directly.** They call the core.

Why this matters: the core can be tested with `bun test` using a fake file system, and if a hot path ever needs native speed, only one adapter changes.

## 3. Repository layout

```
carbon/
  package.json              # the Carbon application and Bun workspaces root
  packages/
    core/                   # @carbon/core
      src/
        platform/           # interfaces: FileSystem, Watcher, SqlDatabases, Trash, SettingsStore
        vault/              # open vault, read/write, tree, external changes
        parser/             # links, tags, frontmatter, headings, plain text
        index/              # schema, indexer, startup scan
        links/              # resolution, backlinks, rename, graph queries
        search/             # full-text queries, fuzzy title matching
        tags/               # tag counts, the tree of tags, notes of a tag
        config/             # vault and app settings
        index.ts            # public API
      test/
        fakes/              # in-memory platform (file system, watcher, SQLite, trash) for tests
  src/                      # the Carbon application: one Tauri project for all platforms
    lib/                    # shared helpers: signals, storage, paths, numbers
    ui/                     # base components: icons, menus, dialogs, buttons, tooltips
    features/               # editor, file-tree, backlinks, search, tags, graph, settings
    shells/
      desktop/              # desktop layout: sidebars, tabs, panels
    platform/               # Tauri implementations of the core interfaces
    workers/                # parsing worker
    dev/                    # dev builds only: measurements, style preview
  src-tauri/                # Tauri: config, capabilities, plugin registration, small commands
  test/
    e2e/                    # end-to-end tests in the real app (tauri-driver)
    fixtures/test-vault/    # the vault the end-to-end tests open
  assets/brand/             # the logo in all its variants, SVG and PNG: the design sources
```

- The application lives in the repository root, not in a separate `app/` folder. There is only one app, so the root `package.json` is both the app package and the workspaces root.

- This is one repository: `hexlabelposition/carbon`. There are no separate repositories per platform, because Tauri builds every target from the same project.
- `@carbon/core` is a private workspace package. It is not published to npm, so the name only matters inside the repository.
- A separate repository is justified only for something that lives on its own, such as a sync server or a website.
- The Tauri folder keeps the default name `src-tauri/`, which the Tauri CLI, `tauri-action` and other tools expect without settings.

## 4. Data model

### 4.1 Vault on disk

A vault is a folder. Carbon reads every `.md` file under it.

```
my-vault/
  Inbox.md
  projects/
    Carbon.md
  attachments/
    diagram.png
  .carbon/
    config.json             # vault settings that should travel with the vault: its id, where attachments and new notes go, daily notes, templates
    bookmarks.json          # the bookmarks, in the order they were added
    drafts/                 # drafts: notes kept out of the file tree (ADR-031)
    trash/                  # deleted entries, one folder each (ADR-031)
      1763372100123/
        .item.json          # where the entry was and when it was deleted
        Carbon.md
```

- `.carbon/` is made when a vault opens, with `drafts/` inside. It holds small, human-readable settings, the drafts and the trash; nothing binary.
- The **index database is not stored in the vault**. It lives in the app cache directory, keyed by vault path. Reason: sync tools (git, Syncthing, cloud drives) would otherwise sync a binary database and create conflicts.
- The **history of the notes** (ADR-037) is not in the vault either, for the same reason: a database of its own, `history-<hash of the vault id>.db` in the app data directory (`SqlDatabases.open(name, "data")`), not the cache, since it cannot be built again. Keyed by the id of `.carbon/config.json`, so it follows a vault that is moved; a copy of the folder shares it. The sandbox keeps a temporary one in the cache, emptied each time it opens. The history is a module that can be turned off in the settings (Modules; `HistoryOptions.enabled`): off, no new versions are kept, the versions kept stay, and nothing of it shows in the interface.
- Hidden folders are ignored by the file tree, the watcher and the indexer, all but `.carbon/drafts`: drafts are indexed, found and linked as any note, and only the file tree leaves them out (`isVaultPath` in `vault/path.ts`). The trash is ignored with the rest of `.carbon`.

### 4.2 Markdown flavor

- CommonMark + GFM (tables, task lists, strikethrough)
- Highlights, as in Obsidian: `==text==`, exactly two `=` on each side, read as strikethrough is (`parser/highlight-mark.ts`); the editor draws them on a tint of the accent
- Wiki links: `[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`
- Embeds: `![[Note]]`, `![[Note#Heading]]`, `![[Note#^id]]` draw that note, section or block in place (editor only; the index sees a wiki link). An embed alone on its line is a block of its own, from a state field as tables are; while the cursor is on its line, that line is the bar of the box and its Markdown is edited there, the note below. A click on the name in the bar opens the note, one on the heading opens it at that heading
- Block ids, as in Obsidian: `^id` at the end of a paragraph or list item, or alone on the line under a quote, table or code block, names that block for `[[Note#^id]]`. Blocks are found on demand from the text (`noteBlocks`, `fragmentRange` in `parser/blocks.ts`), not stored in the index
- Regular Markdown links to local `.md` files count as links too
- Tags: `#tag`, nested `#area/topic`, and `tags:` in frontmatter
- Comments, as in Obsidian: `%%…%%` inside a line, or a block from a line starting with `%%` to the line ending with `%%` (`parser/note-comment.ts`). An unclosed `%%` is text. Nothing inside is indexed: no links, tags, headings or search text. Live preview folds a comment into a small mark until the cursor is in it, then shows it quiet; reading mode hides it; Ctrl+/ comments out the selection or takes the comment off
- Footnotes, as in Obsidian: `[^label]` refers to a definition `[^label]: text` at the top level of the note (lines below indented by four spaces or a tab are more of it), and `^[text]` is a footnote written in place (`parser/footnote.ts`). Footnotes are numbered by their first reference (`noteFootnotes`); a reference with no definition reads as written. A reference is not in the search text, the text of a footnote is, with its links and tags. Live preview shows a reference as its raised number and a definition starts with it; a click goes from one to the other, a hover shows the footnote
- Formulas, as in Obsidian: TeX as `$…$` in a line and `$$…$$` as a block, also in a list or a quote (`parser/math.ts`). Prices such as "$5 and $10" are text, and a `$$` with no other before the next blank line is too. Nothing inside is read as Markdown; the TeX is in the search text. Live preview draws them with KaTeX (`features/editor/math/`), the TeX shows while the cursor is in it, with the block drawn below it
- YAML frontmatter: `tags`, `aliases`, plus arbitrary properties

### 4.3 Index schema (sketch)

```sql
notes(id INTEGER PRIMARY KEY, path TEXT UNIQUE, title TEXT,
      mtime INTEGER, size INTEGER, hash TEXT)

links(source_id INTEGER, target_raw TEXT, target_id INTEGER NULL,
      alias TEXT NULL, fragment TEXT NULL, pos_start INTEGER, pos_end INTEGER)

tags(note_id INTEGER, tag TEXT, tag_key TEXT)

aliases(note_id INTEGER, alias TEXT, alias_key TEXT)
properties(note_id INTEGER, key TEXT, value TEXT)  -- value as JSON
headings(note_id INTEGER, level INTEGER, text TEXT, pos INTEGER)

notes_fts  -- FTS5 virtual table over title and body
```

`links.target_id` is `NULL` for unresolved links (the target note does not exist yet). Backlinks are a query on `links` by `target_id`. Each link also keeps a snippet, the plain text of the paragraph, heading or table row around it, so listing backlinks reads no files.

### 4.4 Note identity and link resolution

- A note is identified by its path relative to the vault root.
- `[[Name]]` resolves in this order: exact path match, then file name match anywhere in the vault (shortest path wins), then alias match.
- A wiki link with a folder, `[[folder/Name]]`, matches only the exact path from the vault root. A Markdown link, `[text](../Name.md)`, matches only its path relative to the note.
- Matching ignores case (in every language) and the Unicode normalization form.
- The index keeps the resolved target in `links.target_id`. When a note is added, removed or indexed again, only the links whose path or name keys could match it are resolved again.
- Renaming or moving a note or folder through Carbon rewrites links in the notes that point to it, and Markdown links inside the moved notes. A wiki link keeps its form: a bare name stays a name while it still finds the note, otherwise it becomes the path from the vault root. Links resolved through an alias are left as they are. A link to another note that the moved note now takes over by name (a shorter path with the same file name) is not changed.
- Renames done outside Carbon are seen as delete + create; links become unresolved until fixed.

## 5. Core modules

### platform (interfaces)

The only way the core touches the outside world.

```ts
interface FileSystem {
  readText(path: string): Promise<string>;
  writeTextAtomic(path: string, content: string): Promise<void>;
  list(dir: string): Promise<Entry[]>;
  stat(path: string): Promise<Stat>;
  exists(path: string): Promise<boolean>;
  mkdir(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string, options?: { recursive?: boolean }): Promise<void>;
}

interface Watcher {
  watch(dir: string, onEvent: (e: FsEvent) => void): Promise<() => void>;
}

interface SqlDatabases {
  // a database file in the app cache directory
  open(name: string): Promise<SqlDatabase>;
}

interface SqlDatabase {
  execute(sql: string, params?: SqlValue[]): Promise<void>;
  select<Row>(sql: string, params?: SqlValue[]): Promise<Row[]>;
  close(): Promise<void>;
}

interface NoteParser {
  // optional: parses and hashes a batch of notes, in a Web Worker in the app
  parse(files: NoteFile[]): Promise<ParsedFile[]>;
}
```

The SQL of the index lives in the core (`index/`), behind the domain-shaped `IndexStore` class: the rest of the core and the UI see notes and links, not SQL. The platform only runs statements, so the schema and the queries are tested with `bun test` on Bun's SQLite in memory (ADR-021).

### vault

- Opens a folder, builds the tree, reads and writes notes.
- **Atomic writes:** write to a temp file, then rename over the original. A crash never leaves a half-written note.
- Subscribes to the watcher, debounces events, turns them into `added / changed / removed`.
- Ignores its own writes so a save does not trigger a reload.
- Checks a content hash before writing, so an external change is never silently overwritten.
- Deleting moves an entry to the trash of the vault, `.carbon/trash` (ADR-031): a folder per entry, named by the time, with the entry as it was and `.item.json`, which says where it was. Restoring puts it back there, under a free name if the place is taken, with the folders above it if they are gone. With the setting "Deleted files go to: system trash", deleting moves to the trash of the operating system instead (`system`). Taking an item out of the vault trash, or emptying it, moves it to the system trash or deletes it for good, as the user picks each time; deleting for good, there or with `permanent`, cannot be taken back.
- Bookmarks are a list of paths in `.carbon/bookmarks.json`, so they travel with the vault. They were called favorites at first, in `.carbon/favorites.json`, which is read when there is no bookmarks file and deleted once one is written. Moves and deletions made through the vault keep it right; an entry another program moved away is left out of `bookmarks.list()` until it is back.
- Drafts live in `.carbon/drafts` (ADR-031): `vault.drafts()` lists them as `vault.tree()` lists the rest. A note moves between the drafts and the vault by an ordinary rename, which rewrites its links.

### parser

- A pure function: `parseNote(text) => { title, headings, links, tags, frontmatter, plainText }`.
- Built on Lezer Markdown (`@lezer/markdown`), the same parser CodeMirror uses, with small extensions for wiki links and tags.
- **One grammar for both the editor and the index.** What the editor highlights as a link is exactly what the index stores as a link.
- Frontmatter is parsed with the `yaml` library (ADR-026).
- No DOM access, so it runs in a Web Worker and in tests.

### index

- **Startup scan:** list the vault, compare `mtime` and `size` with the index, reparse only what changed, drop entries for missing files.
- **Incremental update:** on save or watcher event, reparse one note and replace its rows.
- Schema version is stored in the database. On mismatch the index is deleted and rebuilt. No migrations needed because the index is a cache.

### links

- Link resolution, backlinks with context snippets, unresolved links, rename refactoring.
- Graph queries: whole vault, or local graph around one note with depth N, the links followed either way. Nodes are notes, edges the links from one note to another, counted. Notes that links miss can join as nodes marked missing, spelled as the list of unresolved links spells them; links to files that are not notes never make one.

### search

- Full text: SQLite FTS5 with snippets and ranking. Words are found by their start, `"exact phrase"` as written.
- Syntax, as in Obsidian (`search/query.ts`): `a OR b`, `-a`, brackets, `path:`, `file:`, `tag:` (the start of a tag: `tag:area` finds `#area/topic` and `#areas`), `[property]`, `[property:value]` (also `>5`, `<2026-01`, `null`), `line:`, `section:`, `task:`, `task-todo:`, `task-done:` and `/regular expressions/`. The query is read into a tree. What is text alone at its top becomes the FTS5 query, which ranks and highlights; the rest become filters (`search/filter.ts`), which `IndexStore` turns into SQL.
- Lines, sections, tasks and regular expressions are looked for in the Markdown of the notes (`search/source.ts`), which the index does not keep: the notes the rest of the query and the words asked for leave are read, and the ones that fit become a filter. With nothing to narrow it, as with a regular expression alone, that is every note: about 90 ms in memory for 10,000 notes, and the reading of the files on top. The search stops as soon as its answer is not wanted (`isStale`). A regular expression is tried on a line at a time, so it cannot span lines.
- The hits are sorted by relevance, by name or by when the note changed.
- Languages: the `unicode61` tokenizer folds case in every script and the diacritics of Latin letters. Look-alike letters it keeps apart, Russian "е" and "ё", Polish "l" and "ł", are searched for in every spelling. Text without spaces between words (Chinese, Japanese) is found only by its start; a trigram index would fix that, at the cost of a much larger index.
- Quick switcher: fuzzy matching of titles with fuzzysort (ADR-022), over the notes of the vault tree kept in memory: it works before the index is ready and knows a new note at once. Aliases join when they are parsed (M4).

### tags

- Every tag with the number of its notes, counting the notes of the tags nested in it once each, and the tree of tags built from that.
- The notes of a tag are those of the tags nested in it too: `area` finds `area/topic`. Case is ignored, as for links.
- Renaming a tag rewrites it in every note that has it, with the tags nested in it: inline tags through the grammar, so code and links are left alone, and the `tags` of the frontmatter as written. As with links, a note is written only if it did not change since it was read.

### config

- App settings (recent vaults, last opened note, theme) in the app config directory, through the `SettingsStore` interface. They also hold the vault left open (C-621): the app opens it again at start, showing nothing until then rather than the start screen; a vault the user closed, or one that cannot be opened any more, leads to the start screen.
- Vault settings in `.carbon/config.json`. It holds the `id` of the vault: a UUID made when the vault is first opened, kept when the folder is moved or renamed (`vault/config.ts`); and `attachments`, where files pasted or dropped into a note are saved (`AttachmentLocation`: the vault root, a folder of the vault, the folder of the note, or a subfolder of it; the vault root until set), read at each save, so a change made by hand or synced from another device counts at once. And `newNotes`, where a new note goes when no folder is chosen for it (`NewNoteLocation`: the vault root, a folder of the vault, or the folder of the note open; the root until set): the note made by the button above the file tree, from the quick switcher, by a link by name to a missing note (`[[Idea]]`, found by its name there) or from the graph; the menu of the tree makes it where it was opened. And `dailyNotes`, how the daily notes are kept (`vault.dailyNotes`, `DailyNoteSettings`): their folder, the format of the date they are named by (`formatDay`: YYYY, YY, MM, M, DD, D, text in [brackets] as it is, a "/" makes folders; YYYY-MM-DD at the root until set), and a note they start from, its `{{date}}`, `{{time}}` and `{{title}}` filled in (`fillTemplate`), offered from the folder of templates. Today's note is made the first time it is opened that day, from the toolbar or the palette. The daily notes are a module that can be turned off (Modules; off, neither their command, their button nor their settings show). So is the unique note of the toolbar, a note named by the date and minute it is made (off, neither its command nor its button shows). And `templates`, the settings of the templates (`vault.templates`, `TemplateSettings`): their folder (the root until set) and the formats `{{date}}` and `{{time}}` are written by (`formatDate`: the tokens of `formatDay` and HH, H, hh, h, mm, m, ss, s, A, a; YYYY-MM-DD and HH:mm until set), chosen in the settings from a list or written by hand; and `newNote`, the template every new note made without a text of its own starts from (`newNoteText`, asked by `notes.create`; a daily note too when it has no template of its own; not a note made in the folder of templates), in place of its name as a heading; "Templates: Insert template" in the palette puts one, picked from a list of that folder, in place of the selection of the note open, its fields filled in for it (`vault.templates.render`) and its frontmatter merged into the note's (`insertTemplate`: a property the note lacks is added, a list gets the items it lacks, any other keeps the note's value; a note as yet untouched, empty or with only the text a new note starts with, `notes.startText`, is replaced by the template whole, so its name heading is not there twice); "Insert current date" and "Insert current time" write the moment in those formats; "Fill in fields in this note" fills in the fields of the note itself (`fillFields`); "New note from template" makes a note from one, where new notes go, named "Untitled" or numbered (`vault.templates.createNote`). A `{{cursor}}` in a template is taken out and the cursor put there (`takeCursor`), when it is inserted, a note made from it or a daily note; the editor shows these fields in the color of the accent, outside code, and suggests them after "{{" (`editor/template-fields.ts`); they are a module that can be turned off (Modules; off, no note starts from a template: `setForNewNotes`, and `open(day, { template: false })` of a daily note). Other keys in the file are kept when it is written; a file that cannot be parsed is left as it is, and the vault gets an id for this session only, as on a read-only drive.

## 6. Public API and events

The UI talks to the core through one object. Sketch:

```ts
const vault = await Vault.open(path, platform)

vault.id                        // from .carbon/config.json, made on first open
vault.tree()
vault.drafts()                  // the tree of .carbon/drafts, which tree() leaves out
vault.bookmarks.list() / has(path) / add(path) / remove(path)
vault.trash.list() / readText(id) / readBytes(id) / restore(id) / remove(id, { system }) / empty({ system })
vault.notes.read(path)
vault.notes.write(path, content, baseHash)
vault.notes.create(path) / rename(from, to) / remove(path)
vault.folders.create(path) / rename(from, to) / remove(path)
vault.attachments.read(path) / save(name, bytes) / import(source) / find(note, target)

vault.composer.extract(source, text, target, { create }) / merge(from, into)
vault.links.backlinks(path) / outgoing(path) / unresolved() / suggest(prefix)
vault.links.unlinked(path) / linkMention(source, at, target) / aliases()
vault.search.query(text, { sort, limit, isStale }) / locate(path, text) / titles(text)
vault.tags.all() / tree() / notes(tag) / of(path) / suggestions(path, written) / rename(from, to)
vault.properties.all() / notes(key) / rename(from, to)
vault.graph.global({ missing, tag }) / local(path, depth, { missing })
vault.history.list(path) / text(id) / save(path, text, label) / rename(id, label) / remove(id) / seal(path, source) / configure({ intervalMs, keepDays })

vault.on('changed', ...)        // file added, changed or removed outside the editor
vault.on('index:progress', ...) // startup scan: done of total new and changed notes
vault.on('index:ready', ...)    // startup scan done
vault.on('index:updated', ...)  // later changes are in the index: queries may answer differently
vault.on('rewritten', ...)      // the vault rewrote a note itself (links, a renamed tag): an open editor reloads it
vault.indexStatus               // scanning, ready or failed, for listeners that come late
vault.on('tree', ...)           // the app itself added, moved or deleted something
vault.on('conflict', ...)       // open note changed on disk while it has unsaved edits
vault.on('bookmarks', ...)      // a bookmark was added, taken off, moved or deleted
vault.on('trash', ...)          // the trash got, gave back or dropped something
vault.on('history', ...)        // the versions of a note changed
```

- Types are ordinary shared TypeScript types. No code generation.
- All methods are async and never block the UI thread for long.

- `vault.composer` (`vault/composer.ts`) takes notes apart and puts them together. `extract` puts a part of a note in a new note or at the end of another and gives the link to write in its place, which the editor does. `merge` puts a whole note at the end of another, merges its properties as a template's (`mergeProperties`), points the links to it at the other (`LinkRewriter.prepareMerge`) and only then moves it to the trash. The app offers both in the menus of a note and the palette (`features/composer/`), the note picked from the list of the quick switcher (`NoteListDialog`, `useNoteSearch`).

## 7. Tauri usage

Carbon uses Tauri as a native layer through official plugins. `src-tauri/` contains what the Tauri CLI generates (config, capabilities, plugin registration lines) and the few custom commands listed below.

| Need                                   | Plugin                                                     |
| -------------------------------------- | ---------------------------------------------------------- |
| Read, write, list, rename, watch files | `fs` (file watching needs its `watch` feature enabled)     |
| SQLite index                           | `sql` with the `sqlite` feature                            |
| Pick a vault folder                    | `dialog`                                                   |
| Keep access to picked folders          | `persisted-scope`                                          |
| Open external links                    | `opener`                                                   |
| App settings                           | `fs`: `settings.json` in the app config directory          |
| Updates from the GitHub releases       | `updater`, with `process` to start the app again           |
| Cut, copy, paste in the note menu      | `clipboard-manager`: the WebView cannot read the clipboard |
| Move to the system trash               | no plugin: the `move_to_trash` command (ADR-019)           |
| Copy a dropped file into the vault     | no plugin: the `import_file` command (ADR-020)             |
| List every note with its size and time | no plugin: the `list_notes` command (ADR-028)              |
| Several statements in one transaction  | no plugin: the `sql_batch` command (ADR-029)               |
| List the font families of the system   | no plugin: the `list_fonts` command (ADR-035)              |

**M0 measurements**

Measured on 2026-11-11 on the author's Linux machine, with `bun tauri dev --release` and a generated vault (`bun gen:vault`): 10,000 notes, 19.4 MB, about 50,000 links. The measurement panels were in `src/dev/bench`, shown in the dev panel of the shell; both are gone since, the git history has them.

_Reading files through the `fs` plugin (C-007)._ Each read is one call across the WebView bridge.

| Step                                 | Time            |
| ------------------------------------ | --------------- |
| List all folders (251), 16 at a time | 27 to 52 ms     |
| Read all notes, 1 at a time          | about 2,000 ms  |
| Read all notes, 4 to 32 at a time    | 660 to 1,100 ms |
| Read all notes, 64 to 256 at a time  | 610 to 710 ms   |

- Concurrency helps up to about 64 reads in flight and is flat beyond that. The startup scan uses 64.
- A full read of the vault costs well under a second, and later starts read only changed files.

_SQLite through the `sql` plugin (C-008)._ SQLite 3.46.0 with FTS5 available. One run fills `notes`, `links` and the FTS5 table.

| Rows per `INSERT` | Journal `delete`, 10k notes | Journal `wal`, 10k notes  |
| ----------------- | --------------------------- | ------------------------- |
| 1                 | about 558 s (extrapolated)  | about 94 s (extrapolated) |
| 50                | 6.6 s                       | 3.2 s                     |
| 200               | 2.4 s                       | 1.5 s                     |
| 1,000             | 1.1 s                       | 0.9 s                     |

| Query on the full index (WAL)           | Time       |
| --------------------------------------- | ---------- |
| Full-text search, 20 best hits          | 4 to 9 ms  |
| Backlinks of one note                   | under 1 ms |
| Reindex one note (3 deletes, 3 inserts) | 10 ms      |

- The search numbers are a worst case: in the generated vault every word occurs in almost every note, so all 10,000 notes match and are ranked.
- The plugin has no transaction API and uses a connection pool, so every statement is its own transaction. Row-by-row writes are unusable. Multi-row `INSERT` statements are fast.

**C-602 measurements of the core**

Measured on 2026-11-16 with `bun run bench` on a generated vault of 10,000 notes (19.4 MB): the whole `Vault` on the in-memory platform of the tests, with Bun's SQLite. It leaves out the WebView bridge and the plugins, which add to each number, as the M0 tables above show.

| Step                                   | Before     | After      | Budget |
| -------------------------------------- | ---------- | ---------- | ------ |
| First index, parsing on one thread     | 9.2 s      | 9.1 s      | 10 s   |
| First index, 4 parse workers, pipeline | -          | 4.0 s      | 10 s   |
| Start with the index built             | 185 ms     | 180 ms     | 1 s    |
| Full-text search                       | 33-41 ms   | 12-29 ms   | 50 ms  |
| Quick switcher                         | under 5 ms | under 5 ms | 16 ms  |
| Reindex after saving one note          | 3 ms       | 3 ms       | 50 ms  |
| Tags with counts (panel, suggestions)  | 100 ms     | 20 ms      | -      |
| Notes of a tag                         | 9 ms       | 2 ms       | -      |

- Parsing is the slowest step of the first index: 5.2 s of the 9.2 s, 3.3 s of it in Lezer itself (CommonMark 1.5 s, GFM 1.1 s; the wiki link and tag extensions add 0.3 s). Hashing takes 1.4 s, writing the index 1.75 s.
- So the app parses in up to four workers, each batch shared out among them, and the scan reads the next batch and writes the one before while a batch is parsed.
- Tags with the tags nested in them are written with each note (`tag_parts`), so counting them needs no recursive query.
- A search returns 50 hits by default, not 100: each hit costs about 0.2 ms for its snippet and highlights.

**C-602 measurements of the app**

Measured on 2026-11-16 on the author's Linux machine, in a release build made with `VITE_CARBON_TIMING=1 bun tauri build --no-bundle`, which shows these timings in the sidebar. Same vault of 10,000 notes. Memory is the PSS of the app's three processes: shared libraries such as WebKitGTK and the graphics driver are split among the processes that use them, where RSS counted them in full for each (about 960 MB in a dev build).

| Step                                     | Before     | After  | Budget |
| ---------------------------------------- | ---------- | ------ | ------ |
| Window shown after start                 | -          | 0.19 s | -      |
| Vault opened to index ready, index built | 1.5 s scan | 0.18 s | 1 s    |
| First index                              | 13.9 s     | 7.4 s  | 10 s   |
| Memory, start screen                     | -          | 333 MB | -      |
| Memory, vault of 10,000 notes open       | -          | 347 MB | 400 MB |

- With the index built, the scan made a `stat` call across the bridge for each note: 1.5 s. `list_notes` gives them all in one call (ADR-028).
- The first index waited 9.1 s of its 13.9 s on writes: every statement of the `sql` plugin is a commit, and every commit waits for the disk. In transactions (ADR-029), 2.4 s. Parsing, 4.4 s in four workers, is the slowest step now.
- A vault of 10,000 notes adds about 14 MB to the empty app.

**What follows for the index store**

- The database runs in WAL mode. The setting is stored in the database file, so it is set once at creation.
- Bulk writes use multi-row `INSERT` statements of up to 1,000 rows.
- Replacing notes takes many statements. They run in two transactions through `SqlDatabase.batch`, a small Rust command on the pool of the plugin (ADR-029): the notes, then their rows. A crash in between leaves notes without their rows, which the startup scan repairs: the index is a cache.

**Native code policy**

- Carbon starts with zero custom native code. The exceptions are `move_to_trash` (ADR-019) and `import_file` (ADR-020): no official plugin can do either, so each is a few lines of Rust.
- Rust is introduced gradually: one small Tauri command at a time, only where a measurement shows a real need, and always behind a platform interface. Nothing else in the app changes. The first one for speed is `list_notes` (ADR-028): with an index built, the startup scan took 1.5 s of `stat` calls for 10,000 notes.
- Go or other languages are not embedded in the app as a sidecar. A sidecar means a second process, a second bridge on top of the WebView bridge, a separate binary per platform, and no clear path to mobile.
- Go remains a good choice for separate services, such as a future sync server.

## 8. UI

### Structure

- React + TypeScript + Vite, styled with Tailwind CSS.
- Feature folders: `editor`, `file-tree`, `backlinks`, `search`, `tags`, `graph`, `settings`.
- State: a small store for app state (open vault, open notes, panels). Core data is fetched through the core API and refreshed on core events.
- Long lists (file tree, search results) are virtualized.
- Theme: dark and light, built on CSS variables that Tailwind reads. Default palette: graphite and silver tones. One accent color stands out of them, sparingly: a switch that is on, a done task, selected text, a progress bar (`--cb-accent`, `bg-accent`). By default it is teal, `#00a896`, which holds up on both backgrounds; the settings offer a few others and a color of the user's own, from a color picker of our own in place of the GTK dialog (`src/ui/ColorPicker.tsx`, with the colors picked last), the same in both themes (`accentPreference`, set on the root element). The default is still set in each theme (`--cb-accent-default`, with `--cb-on-accent` for marks drawn on it), so the themes can get shades of their own if one color stops fitting both.

### Layers of the app

The application in `src/` has three layers of React code over shared helpers and the core. Each may import only from the layers below it; ESLint enforces it (`no-restricted-imports` in `eslint.config.ts`).

| Layer                | Folder                          | Knows about                                                |
| -------------------- | ------------------------------- | ---------------------------------------------------------- |
| Shell                | `src/shells/*`                  | Features, base components, the core                        |
| Features             | `src/features/*`                | Other features, base components, the core (never a shell)  |
| Base components      | `src/ui/`                       | React, base-ui and the translations (`features/i18n`) only |
| Shared helpers       | `src/lib/`                      | React and the types of the core only                       |
| Platform and workers | `src/platform/`, `src/workers/` | The core interfaces                                        |

**Shared helpers (`src/lib/`).** Small functions every layer uses, with tests, knowing nothing of the app above them:

- `signal.ts`: `createSignal()` and `useSignal(signal, read)`, the state of a module read by components (which dialog is open, what is dragged, the preferences). A module that keeps state of its own uses it, not a set of listeners of its own.
- `storage.ts`: `readStored`, `readStoredJson`, `writeStored`, `writeStoredJson`, `removeStored`: localStorage that may be missing or full, read as nothing and written as a no-op then.
- `paths.ts`: vault-relative paths (`parentOf`, `nameOf`, `titleOf`, `folderLabel`, `joinPath`, `isWithin`, `rebase`, `findNode`).
- `numbers.ts` (`clamp`), `guards.ts` (`isRecord`), `motion.ts` (`prefersReducedMotion`).

A helper written a second time moves here. The translation of errors stays in `features/i18n/error-text.ts` (`errorText`): it needs the texts.

**Base components (`src/ui/`).** What every feature draws with, in the look of the app (ADR-036). No feature logic, no vault, no Tauri:

- `icons/`: every icon of the app is a component, `<CloseIcon className="size-5" />`, drawn in the frame of `Icon` (16 by 16, lines in the colour of the text, 1.25 wide, round ends). A new icon is made with `createIcon(name, shapes, defaults?)` in the file of its group (`app-`, `common-`, `edit-`, `file-`, `format-`, `link-`, `note-`, `settings-`, `table-`, `window-icons.tsx`) and imported from `ui/icons`. Data that names an icon, such as a menu item or a toolbar button, holds the component (`IconComponent`), not a string. `PanelIcon` is the one icon with props of its own. The icons that CodeMirror widgets draw as HTML strings (callouts, the image and find bars) stay in their editor files.
- `menu/`: the parts of a menu in the look of the app, for both `Menu` and `ContextMenu` of base-ui, which share them: `MenuPanel` (portal, positioner and box in one), `MenuItem`, `MenuSeparator`, `MenuLabel`, `MenuItemBody` (icon, text, keys), `MenuToggle` (an item on or off with its tick), `MenuRadioGroup`, `MenuSubmenu`, and the ticks `MenuCheckboxMark`, `MenuRadioMark`, `MenuMark`. Their classes are in `menu-styles.ts`.
- `dialog/`: `AppDialog` (the dialog over the window that leaves the top row out), `DialogHeader` and `DialogCloseButton`, `QuestionDialog` and `QuestionButton` (asks before something that cannot be undone, the safe answer focused), and the count and the id of the open dialog.
- Buttons and controls: `button-styles.ts` (`toolButton`, `secondaryButton`, `solidButton`, `textButton`, `dialogButton`), `IconButton` (a square with an icon and its tooltip), `ToolbarIconButton` (the look of the strip at the left edge), `TopRowButton` (the look of the buttons in the top row: the panels, the graph, the calendar, the notifications), `controls.tsx` (`SettingSelect`, `SettingSwitch`), `ColorPicker`, `SortMenu` and `sort-option`.
- Small parts: `Tooltip`, `ScrollArea`, `Shortcut` (keys in boxes), `ErrorBanner` (a problem to read and close, across a panel), `DisclosureChevron` (the arrow of a row that opens), `use-scroll-fade.ts`, `pointer-outside.ts`, `cx` (joins classes).

Before writing markup in a feature, look in `src/ui/` for the part: a button with an icon is an `IconButton`, a menu is made of `menu/`, a question is a `QuestionDialog`. A part used by two features or more moves to `src/ui/` once it has no feature logic left.

**Features (`src/features/<name>/`).** The logic of one thing the app does (hooks, state, loading from the core) and the components that show it, shared by any shell. A large feature is split into folders by what they are about; the editor is the largest:

- `editor/`: `NoteEditor` (one open note), `MarkdownEditor` (the React component of CodeMirror), with `editor-setup.ts` (the extensions of a note in their order, the hosts that reach the note), `use-editor-compartments.ts` (options switched in place) and `editor-text.ts` (a new text shown, the place in the view kept); `note-session.ts` and `use-note-document.ts`, and helpers shared by the parts below.
- `editor/header/`: the bar above a note (`NoteHeader`, the name and title fields, the mode menu, the menu of more, the menu of its parts). `editor/stats/`: the bar below it and the save indicator.
- `editor/context-menu/`: the menu of the right button: `useEditorMenu` (what it was opened on, what its items do), `TargetItems` (heading, link, image, table, code), `EditItems`, `NoteLookItems`, `PaneItems` (split, close the pane or the tab).
- `editor/formatting/`: the formatting commands (`inline-marks.ts`, `insert-links.ts`, `comments.ts`, `block-format.ts` over the shared helpers of `formatting.ts`), the formatting bar (`FormatBar`, `FormatBarMenu`, `HeadingMenu`, `format-buttons.ts`), tidying a note, list input.
- `editor/live-preview/`, `editor/code/`, `editor/table/`, `editor/images/`, `editor/links/`: the decorations of live preview and the code, tables, images, links and tags they draw. A large preview is split by layer, the decorations on top: `images/` has `live-preview-image.ts` over `image-widgets.ts`, `image-reveal.ts`, `image-sizes.ts` and `image-host.ts`, with `image-input.ts` apart; `table/` has `live-preview-table.ts` over `drawn-table.ts`, `table-handles.ts` (the handles in the room around a table that move its rows and columns, and the buttons that add one, over the pure `table-drag.ts`), `table-selection-frame.ts`, `table-cells.ts`, `table-model.ts` and `table-places.ts`; `live-preview/` has `live-preview-frontmatter.ts` over `frontmatter-widget.ts`, `frontmatter-source.ts`, `frontmatter-theme.ts` and `frontmatter-state.ts`, `live-preview.ts` over `live-preview-widgets.ts` and `live-preview-theme.ts`, `live-preview-embed.ts` over `embed-lines.ts` and `embed-widget.ts`. Find and replace is `find-replace.ts` over `find-panel.ts` and `find-matches.ts`; the DOM of CodeMirror panels and widgets is built with `widget-dom.ts`.

Other large features follow the same rule: `settings/groups/` holds one file per group of the settings dialog with the rows they share (`SettingsRows`); the search of the dialog (`settings-search.ts`) draws every group at once and each row leaves itself out unless its name, hint, card or group has the words typed, so there is no list of settings to keep in step, and what stands in a card without being a `Row` marks itself with `data-setting` (`RowBlock`); `graph/` parts the canvas (`GraphCanvas`, with `use-graph-pointer.ts` and the pure `graph-highlight.ts`) from the views that use it (`GraphView`, `LocalGraphView`); `emoji/` parts where an emoji goes (`emoji-target.ts`) from the panel and the grid; `file-tree/` has its menu and notices beside the tree, and its hook (`use-file-tree.ts`) over the pure `tree-rows.ts` and `tree-history.ts` (undo and redo) and `use-tree-listing.ts`; `FileTree.tsx` takes its keys (`tree-keys.ts`), dragging (`use-tree-drag.ts`) and commands (`use-tree-commands.ts`) from beside it; `workspace/` has the reducer of the tabs (`workspace-state.ts`) over the tree of splits (`layout-tree.ts`), and reading it back (`workspace-parse.ts`). What two features share and no base component should know (it opens notes) goes in a feature of its own: `facets/` holds what the tags and the properties panels share, the rename menu of a list (`RenameContextMenu`) and the notes of the key picked (`FacetNotes`).

**Shells (`src/shells/<form factor>/`).** Where the features are mounted and how the panels are arranged, nothing more. The desktop shell:

- `DesktopShell.tsx`: the window, its commands and what is mounted where; `DialogHosts.tsx`: the dialogs shown while open (palette, search, switchers); `graph-views.ts`: the graph views, loaded when first shown.
- `top-row/`: the mark, the tabs and their menu, the panel, graph and calendar buttons, the window buttons and the menu of the row. The calendar (`features/calendar/`, a module, on until turned off) is a month below its button: a dot marks the days with a daily note (`vault.dailyNotes.existing`), a click opens the note of a day or makes it (`askForDay`). The notifications are a module still in the making, marked experimental in the settings (Modules) and off: they cannot be turned on yet, and neither their bell, its item in the menu of the row, "Show notifications" in the palette nor their dialog shows. So are the sync between devices and the interactive mode, which have nothing behind them yet. `toolbar/`: the strip at the left edge (`Toolbar`, its menu, the sortable group and `useSortableColumn`, `ToolbarHost` that fills it, the vault menu). `sidebar/`: the left panel and its views. `note-area/`: the panes of a tab as a split layout (`SplitLayout`, `split-layout.ts`, `PaneDropZone`), the graph and the watermark. `right-panel/`: the outline, backlinks and local graph. `panels/`: sliding and resizing panels and the sizes they share. `guards/`: hooks that keep the WebView from doing what the app does itself.

Rules that keep this layout easy to work in:

1. A component file holds one main component and the small parts only it uses; once it passes about 300 lines or does two things, its parts go to files beside it, and its logic to a `use-*.ts` hook.
2. Duplicated markup becomes a base component, duplicated classes a constant in a `*-styles.ts` file: Tailwind needs whole class names, so a style is a string, not built from pieces.
3. No icon is drawn inline: an `<svg>` in a feature or a shell is a bug, but for the logo (`brand/`).
4. Logic that needs no React or DOM goes in a plain module beside the hook or the widget that uses it (`tree-rows.ts`, `layout-tree.ts`, `graph-highlight.ts`, `table-places.ts`), with a test of its own. A module split by layer imports downwards only: no two modules import each other.

### Shells

Desktop and phone layouts differ too much to stretch one layout over both. Carbon shares everything that does not depend on screen size and keeps the layout separate.

| Part                                           | Shared?                               |
| ---------------------------------------------- | ------------------------------------- |
| Core (`@carbon/core`)                          | Fully shared                          |
| Feature logic (hooks, state, data loading)     | Shared                                |
| Small components (buttons, list items, inputs) | Shared, adapted with Tailwind         |
| Shell (how panels and navigation are arranged) | One per form factor, in `src/shells/` |

- Only the desktop shell exists for now. A mobile shell is an idea, not a plan.
- A shell decides which features it mounts. A reduced mobile feature set needs no conditions scattered through the code.
- Bookmarks (C-620) are a view of the sidebar with a button of their own: notes and images, added from the menu of the file tree or by the command "Add to bookmarks" for the open note, opened with a click, taken off with the bookmark of the row.
- Searching all notes is a dialog over the blurred window, as the quick switcher (C-619): Ctrl+Shift+F, the toolbar or the palette open it, the arrow keys and Enter open a hit at its first match, a button in the field sorts the hits, the syntax is listed while nothing is typed, and the last query stays for the next time. While it is shut it does not search.
- The properties (`src/features/properties`) are a view of the sidebar with a button of their own, as the tags: every key of the frontmatter of the vault but `tags` and `aliases`, each with its count of notes (`vault.properties.all`, from the `properties` table), sorted as the tags can be. A click on one lists its notes below, each with its value; the right button or F2 renames it in every note (`vault.properties.rename`, through `editFrontmatter`, so values, comments and the order of keys stay).
- Tabs and panes (`features/workspace/workspace-state.ts`), as the tabs of a terminal that splits: one row of tabs at the top of the window, and each tab is one note or several, in a tree of splits side by side (`row`) and one above another (`column`), each part a pane or a split the other way, with its share of the room. A pane shows one note, with its own back and forward history; the bar above the note is the bar of the pane, dimmed in the panes not worked in. A tab is named by the note of its active pane, with the number of its panes when it is split. "Split right" and "Split down", in the menus of a tab and a note and the palette, open the note in a new pane of the tab; Ctrl+click opens a note in a new tab, and a plain click goes to the pane that shows it already, in any tab (links followed in a note open in its pane). Ctrl+W closes the active pane, the last one its tab; the cross of a tab closes it whole. A tab is dragged to another place in the row, or to a side of a pane of the tab shown, which takes in its panes; a pane is dragged by its bar to the row, a tab of its own, or to a side of another pane (`workspace-drag.ts`, `PaneDropZone.tsx`); the menu of a note also takes its pane out to a tab of its own. The panes are drawn as children of the tab at the places their splits give them (`SplitLayout.tsx`), not nested in them, so a pane split or moved within its tab keeps its editor; the line between two parts of a split resizes them. The tabs of each vault are remembered on the device, in the local storage of the WebView (`workspace-store.ts`), and checked against the vault at the next start. Saved layouts (`features/workspace/layouts/`, a module, on until turned off) keep the tabs, and the toolbar and side panels with their widths and views, under a name, in the same storage by vault: a dialog from the toolbar or the palette saves, opens, replaces and deletes them, and the palette offers each by its name. The shell gives them its panels (`usePanelsAccess`); they follow notes renamed in the app, and notes gone since are left out as one is opened.
- The drafts and the trash (ADR-031) show in the sidebar of the desktop shell, from their toolbar buttons or the palette, as the files and the tags: the sidebar has no row of tabs, each view is opened by its button. The drafts are the file tree (`FileTree` with `scope="drafts"`), so everything the tree does works there, and its menu moves a note between the drafts and the vault. The trash (`src/features/trash`) lists what was deleted, the latest first, to read (a note or an image opens in a dialog, read only, with "Restore"), to restore or to take out: to the system trash or for good, asked each time in a dialog over the blurred window, as the other dialogs, for one item or with "Empty trash" for all. Where deleting goes, the vault trash or the system one, is a setting (`deleteToPreference`).

Three rules that keep a second shell cheap:

1. Feature logic never lives inside layout components.
2. Components do not rely on mouse and hover as the only way to do something.
3. No hard-coded panel widths in logic. Sizes are relative.

### Threads

- **Main thread:** UI, editor, calls to Tauri plugins.
- **Parsing worker:** runs `parseNote` for batches of files during the startup scan, so indexing never freezes typing.
- **Graph worker:** force layout of the graph view, one worker per layout, ended when it settles or the graph closes.

### Editor

- A thin bar below a note (C-622) tells its words, characters and reading time, or those of the selection, with the characters without spaces and the lines in its tooltip (`note-stats.ts`). Words are letters and digits of any script, so Markdown marks and the frontmatter count for nothing. The whole note is counted 200 ms after typing stops; a selection at once.
- CodeMirror 6 with the Markdown language package and Carbon's Lezer extensions.
- **Live preview** is built with CodeMirror decorations: syntax marks are hidden and formatting is shown when the cursor is outside the element, raw Markdown is shown when the cursor is inside it.
- A note is shown in one of three modes, chosen in the menu above it (`NoteModeMenu.tsx`, `use-note-mode.ts`): live preview, source (the raw Markdown) and reading (nothing can be typed, only tasks ticked). A fourth, **interactive**, is planned: a module of the settings, marked experimental, that cannot be turned on yet; until then the menu leaves it out.
- The frontmatter shows as a compact block of keys and values, from `readFrontmatter` in the core, and as its YAML while the cursor is in it. YAML that does not parse stays as text. In the block, properties are added, renamed, removed and given values without writing YAML: each change goes through `editFrontmatter` in the core, which keeps comments and the order of keys. The block is a part of the note, as in Obsidian, with no line between it and the text; the cursor at the start of the note, a selection made from the text and Ctrl+A stay in the text; up from the first line or "Edit YAML" opens the YAML. Source mode gives the YAML a monospace font and the colors of a code block, line by line with patterns (`yaml-highlight.ts`): keys stand out, `:`, `-`, brackets and comments are quiet, strings, numbers, dates and wiki links take the link color. In live preview the YAML being edited looks the same. The file keeps one blank line between the frontmatter and the text (`formatNote` puts it in); live preview and reading mode hide it with the block (`textStart`), and source mode shows it. A note has a block only with at least one property: removing the last one removes the frontmatter (`editFrontmatter`) and the blank line below it, "Add property" writes none until a key is typed, then the frontmatter with a blank line below, and two `---` lines with nothing between are horizontal rules (`frontmatterEnd`). As in Obsidian, `---` typed as the first line of a note without properties opens the block for a first property in place of the dashes.
- A code block shows its file and, at the right, a language badge in place of the opening fence; the closing fence is an empty line that closes the box (`live-preview-code.ts`). The opening fence can name the file (`ts src/app.ts`, `title="..."`, `ts:src/app.ts`), lines to highlight (`{2,5-7}`) and added or removed lines in any language: by number (`ins={3} del={2}`), by a `// [!code ++]` or `// [!code --]` note at the end of a line, or with `+` and `-` prefixes after `diff`. The marks stay in the Markdown; the cursor in the block shows them.
- A code block of `mermaid` is drawn as a diagram (`features/editor/diagrams/`); the cursor in it shows its text, with the diagram below, drawn anew once typing stops. It and a block of a formula share the field that puts a widget in place of several lines (`live-preview/drawn-blocks.ts`).
- Headings and items of lists fold in every mode (`features/editor/folding/`), over the folding of CodeMirror; what is folded is kept by note in localStorage, by the text of the folded lines, not in the Markdown. A callout with `-` or `+` after its type folds in live preview and reading, from a field of its own: it starts as its sign says, and a change holds while the note is open.
- Files in a note and in a tab (`features/media/`): `![[file.pdf]]`, audio, video and images are drawn in place (`live-preview/embed-file.ts`), with `#page=3`, `#t=30` and `|300`; the same files open in a tab. The file is looked up in the vault tree (`linkedFile` in the core), read whole into memory, 500 MB at most, and shown from a blob address, which WebKitGTK plays too. What an embed drew is kept for a minute after it leaves the page, so a PDF keeps its place and a video its time.
- A PDF is drawn with pdf.js (ADR-041) by a viewer of our own (`pdf/pdf-viewer.ts`): only the pages in sight have a canvas, with the text over it to select and the links. Links to the web open in the browser. Audio and video use the player of the system: on Linux its codecs are GStreamer packages, which the deb recommends and the AppImage carries (`bundleMediaFramework`: every plugin installed where it is built, see `release.yml`).
- Several cursors (`multi-cursor.ts`): Alt+click, Shift+Alt and the mouse for a rectangle, Ctrl+Alt+Up and Down, Ctrl+D. The page draws only the main selection, the others are marks. A command that moves the cursor into a drawn block leaves several cursors alone.
- Spelling (`features/editor/spelling/`, ADR-040): the words in sight are asked of a worker, each once, and those it does not know get a wavy line once it has also said what they could be, so the menu on a word opens with the suggestions in it; the line is drawn by the editor, not by `text-decoration`, so it fades in, and out once the word is right (`spell-marks.ts`); code, formulas, addresses, tags, names and words in capitals are left out, and so are the cells of drawn tables. It is a module (Modules; `spellingEnabledPreference`), off until turned on, with its languages and the words of the user in a group of settings of its own.
- "Export to PDF" (`features/editor/export/`) goes through `window.print()` and the print dialog of the system, so no custom Rust. The note is drawn whole in a reading view out of sight, in the light theme, waited for until its images, formulas, diagrams and embeds are there, and copied as plain DOM, the only thing the print styles show. WebKitGTK draws the pages after `window.print()` returns, so the copy stays until the next export; it also ignores the margins of `@page`, so above and below the text it keeps those of the printer.
- The document on disk is always plain Markdown.
- A note opened in place of another, or with its tab, is drawn in one frame, with no empty pane between: `useSteadyPanes` keeps the panes drawn before until every note that comes is prepared (`prepare-note.ts`): its text read by its session and the images at its start loaded and measured (200 ms for the images at most, a second in all), which its editor then takes over.
- A note can be open in several panes at once. Its editors share one session (`note-session.ts`): the note is read once, there is one autosave, an edit in one editor is shown at once in the others as a remote change (not saved again, not in their undo), and a conflict is asked about once.
- Save flow: edits are debounced, then `vault.notes.write(path, content, baseHash)`. The core rejects the write if the file on disk no longer matches `baseHash`, which triggers the conflict flow.
- `[[` opens autocomplete with the notes of the vault tree and the aliases from `vault.links.aliases`. An alias is written as `[[Note|alias]]`: the link finds the note by its name and reads as the alias.

### Graph

- The core returns nodes and edges. Rendering happens on canvas or WebGL, not in the DOM.
- The graph, of the vault and local, is a module that can be turned off in the settings (Modules; `graphEnabledPreference`): off, neither view, its commands, its button in the top row nor the tab of the right panel shows.
- The graph view (C-503, `src/features/graph`) takes the place of the notes in the note area, under their tabs, none of them lit, from its button in the top row, lit meanwhile (`GraphButton.tsx`), or the command "Toggle the graph of the whole vault". Opening a note, from the graph or anywhere else, closes it; Escape too.
- The graph follows the notes live (C-508): asked for again 300 ms after the last change the index takes in, an answer equal to the graph shown dropped, so a save that keeps the links leaves it still. A new layout starts from where the notes were, the one stopped half way included, a new note beside one it links to; with nine notes in ten kept it starts cool and only settles the rest. The camera stays where the user left it while the view is the same (the filters, or the note and depth of the local graph); another view is fitted.
- Layout: d3-force in a worker (`src/workers/graph-layout-worker.ts`), Barnes-Hut with a coarse theta. It sends the positions every 100 ms as it settles, so the graph shows at once and settles in view, and the camera follows it until the user moves it. The positions are kept per vault while the app runs: opened again, the graph starts where it was left, cooler, and only new notes move far.
- The camera, the pointer and picking are the graph view's own, the same whatever draws: drag to move, the wheel or plus and minus to zoom about the pointer, arrows to move, a click opens the note under the pointer (Ctrl or Cmd: in a new tab). Hovering a note (C-505) draws it, its neighbors and its links out, links in the ink of the text, with their titles at any zoom, and fades the rest; in sigma.js through its own `isHighlighted` states, so nothing is processed again. The note under the pointer is found in a grid of cells over the positions, not by the renderer.
- A renderer only draws (`GraphRenderer`): the positions, the camera, the current note, the highlight, the colors of the theme. Notes are sized in units of the layout and grow with the zoom, never smaller than 1.5 px; links are one pixel wide; titles show once a note is 5 px across. sigma.js draws (ADR-030), Canvas 2D where WebGL 2 is missing; both draw the same picture.
- Filters of the graph view (C-506), remembered between starts: a tag, with the tags of the vault offered, keeps the notes with it or one nested in it (in the core: `vault.graph.global({ tag })`); notes without links can be hidden (in the UI, from the edges, so a note whose links all lead out of the tag counts as one); the notes that links miss can be shown, fainter, and clicking one makes it, as a link does.
- Size and color (C-507), set beside the filters: a note grows with the square root of its links, up to 4 times; notes can be colored by their folder at the vault root or by the first part of their first tag (the core gives each node the tags of its note). Only the three largest groups get a color (`--cb-group-*`, from the validated categorical palette of the data viz guide): notes of every group stand side by side, and no more than three hues stay apart for every kind of color vision then. The rest are gray, as "Other". A group keeps its color while it stays among the three largest, so a filter does not repaint the others; the legend lists the groups with their counts, and pointing at one highlights its notes, so a group is told by more than its color. The current note is drawn in the ink of the text, apart from every group.
- The local graph (C-504) is a view of the right panel, beside the outline and the backlinks, or the command "Toggle local graph": the notes at most 1, 2 or 3 links from the current note, either way, with the depth remembered between starts. It is asked for again whenever the index takes in a change, as the backlinks are; an answer equal to the one shown is dropped, so an autosave that keeps the links leaves the graph still. Clicking a note opens it in the tab, and the graph moves to it, its layout starting from where the notes it shares with the last one were. Titles always show in it.
- The graph view is loaded the first time it is shown: sigma.js would add about 450 kB to the start of the app.
- The renderer was picked with a prototype (C-502), removed after the decision: Canvas 2D, Pixi.js and sigma.js drew the same graph of 10,000 notes, laid out with d3-force in a worker, while the camera panned in a loop and zoomed 8 times in and out, each timed for 8 s.

**C-502 measurements**

Measured on 2026-11-17 in the app (`bun tauri dev`, WebKitGTK) on the author's Linux machine: the generated vault of 10,000 notes with 47,299 links, view 531 by 388 px.

| Renderer  | Setup   | Frames per second | Frame p50 | Frame p95 | Worst frame |
| --------- | ------- | ----------------- | --------- | --------- | ----------- |
| sigma.js  | 616 ms  | 51.9              | 18 ms     | 24 ms     | 57 ms       |
| Pixi.js   | 142 ms  | 28.2              | 39 ms     | 51 ms     | 65 ms       |
| Canvas 2D | 2358 ms | 0.8               | 1731 ms   | 2272 ms   | 2272 ms     |

- sigma.js is the smoothest, and felt so too. Canvas 2D in WebKitGTK is too slow for a large vault: it stays only where WebGL 2 is missing.
- WebKit hides the name of the GPU (`WebGL: Apple GPU`). The GPU is real all the same: in headless Chromium without one, WebGL in SwiftShader on the CPU, Pixi.js gave 1.8 frames per second and sigma.js 0.6.
- `vault.graph.global()` took 751 ms; the d3-force layout, 16.8 s for 300 ticks. The graph view shows the layout as it settles (C-503).

## 9. Key flows

**Open vault**

1. UI calls `Vault.open(path, platform)`.
2. Core lists the tree and returns. The UI is usable.
3. Core runs the startup scan in the background: changed files are read, parsed in the worker, written to the index. Emits `index:progress`, then `index:ready`.
4. Features that need the index (search, backlinks, graph) show a loading state until `index:ready`. They read `vault.indexStatus` when they subscribe, since the scan may be done before they do.

**Edit and save**

1. User types. CodeMirror updates locally.
2. After a short pause, UI calls `vault.notes.write`.
3. Core writes atomically, reparses the note, updates the index.
4. Core emits an event so backlinks, tags and graph refresh.

**External change**

1. Watcher reports a change, core debounces and reindexes the file.
2. If the note is open and clean, the editor reloads it.
3. If the note is open with unsaved edits, UI gets `conflict` and asks the user which version to keep.

**Rename**

1. UI calls `vault.notes.rename(old, new)`.
2. Core renames the file, finds all notes linking to it, rewrites those links, reindexes the affected notes.

## 10. Cross-platform, security, privacy

| Order | Platform   | WebView                   | Status                                        |
| ----- | ---------- | ------------------------- | --------------------------------------------- |
| 1     | Linux      | WebKitGTK                 | Primary. Developed and tested here every day  |
| 2     | Windows    | WebView2 (Chromium based) | Planned for v0.1, tested before release       |
| later | Android    | Android System WebView    | Under consideration, first in line after v0.1 |
| later | macOS, iOS | WKWebView                 | Under consideration, no hardware to test on   |

- Each platform uses a different browser engine. CSS and editor behavior must be tested on every supported platform.
- Android would need three things the desktop does not: a mobile shell, a `FileSystem` adapter for the app sandbox, and sync.
- The one network access is the update check at start (ADR-034), which a setting turns off. No telemetry, no account.
- Tauri capabilities are limited to the plugins listed above. File access is scoped to the opened vault and the app's own config and cache directories.
- Strict Content Security Policy. Remote content in notes (images from the web) is off by default: a line with the site and "Show" stands in for each image, a click loads that one for the rest of the run, and a setting loads them all. A loaded one is fetched without a referrer.

### Known limitations

Behavior of a platform or its WebView that the app cannot change. Each was checked so it is not looked into again.

**Linux, Wayland: resizing the window lags.** Seen on GNOME with WebKitGTK, checked on 2026-11-15.

- While the window is resized, the WebView draws the new size a few milliseconds late. For that moment the last frame is shown stretched to the new size, so text seems to grow or shrink and then snaps back, and the strip the page has not reached yet is empty.
- It is the window system and the WebView engine, not the layout: every font size is in pixels, nothing depends on the window size. Obsidian, on Chromium, behaves the same.
- In a maximized window the empty strip is painted in the background color of the theme (`useWindowShape`), so it does not show as a grey band. A window that is not maximized is transparent (for its rounded corners, ADR-023), so the strip shows what lies behind the window; transparency also makes resizing a little slower.
- Tried and dropped: `WEBKIT_DISABLE_DMABUF_RENDERER=1` and `WEBKIT_DISABLE_COMPOSITING_MODE=1` show a black area instead, which is worse. Running under X11 (`GDK_BACKEND=x11`) was not tried: it may resize differently, but it can blur text at fractional display scales and leaves Wayland.

## 11. Testing and quality

- **Core:** `bun test` with in-memory fakes for `FileSystem` and `SqlDatabases` (Bun's SQLite, in memory). Fixture vaults for link resolution and rename.
- **Parser:** a shared corpus of Markdown samples with expected links and tags, used by both parser tests and editor tests.
- **Benchmarks:** a generator creates vaults with N notes, links and tags. Results are compared with the budgets in section 1.
- **UI:** component and logic tests. The runner is not chosen yet (open question 7).
- **End to end:** the main flows in the real app on Linux, `bun run e2e` (ADR-033): the debug build under `tauri-driver`, with a profile of its own and the test vault, so the user's vaults are never touched.
- **CI:** type check, lint, tests, a build on Linux and Windows, and the end-to-end tests on Linux under a virtual display.

## 12. Decision log

| ID      | Decision                                                                                                                                                                                                                                           | Status                     | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADR-001 | Core logic in a standalone TypeScript library (`@carbon/core`). Replaces the earlier plan of a Rust core                                                                                                                                           | Accepted                   | One language for the whole app, fastest route to MVP, parser shared with the editor. Rust stays possible for hot paths behind the platform interfaces                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ADR-002 | Tauri 2 as the desktop shell, used through official plugins only                                                                                                                                                                                   | Accepted                   | System WebView means small binaries and lower memory than Electron. No custom Rust needed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ADR-003 | Markdown files are the source of truth, the index is a rebuildable cache                                                                                                                                                                           | Accepted                   | No lock-in, works with git and other editors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ADR-004 | React + TypeScript for the UI                                                                                                                                                                                                                      | Accepted                   | Known stack, largest ecosystem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ADR-005 | CodeMirror 6 with live preview                                                                                                                                                                                                                     | Accepted                   | Proven for Markdown live preview, keeps files as clean Markdown                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ADR-006 | No built-in sync in v0.1                                                                                                                                                                                                                           | Accepted                   | A vault is a folder, external tools already work                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ADR-007 | MIT license                                                                                                                                                                                                                                        | Accepted                   | Simple, familiar, maximum freedom for users and contributors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ADR-008 | Index stored outside the vault, in the app cache directory                                                                                                                                                                                         | Accepted                   | Avoids sync conflicts on a binary file                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ADR-009 | SQLite with FTS5 for index and search, behind the `IndexStore` interface (refined by ADR-021)                                                                                                                                                      | Accepted                   | One engine for links, tags and search. Confirmed by the M0 measurements: FTS5 is available, 10k notes are indexed in about 1 s (section 7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ADR-010 | Tailwind CSS for styling                                                                                                                                                                                                                           | Accepted                   | Fast to build UI with                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ADR-011 | Bun as package manager and script runner. `bun test` runs the core tests; the UI test runner is open                                                                                                                                               | Accepted, test runner open | One fast tool. Fall back to another tool only where Bun does not work. See open question 7                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ADR-012 | One Markdown grammar (Lezer) shared by editor and index                                                                                                                                                                                            | Accepted                   | No drift between what is shown and what is indexed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ADR-013 | Obsidian vault compatibility is not a goal for v0.1                                                                                                                                                                                                | Accepted                   | Keeps scope small. Listed under ideas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ADR-014 | One monorepo with one Tauri project for all platforms                                                                                                                                                                                              | Accepted                   | Tauri builds every target from one project. Core and UI change in one commit. One CI and one issue list for a solo developer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ADR-015 | Platform order: Linux, then Windows for v0.1. Android, macOS and iOS are ideas                                                                                                                                                                     | Accepted                   | Carbon solves its author's own needs first. No hardware to test Apple platforms                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ADR-016 | Shared feature logic, separate layout shell per form factor                                                                                                                                                                                        | Accepted                   | Layouts differ too much to share, logic does not                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ADR-017 | Native code is added gradually as small Rust commands behind platform interfaces. No Go sidecar                                                                                                                                                    | Accepted                   | Keeps one process and one bridge. Lets Rust be learned in small, isolated steps                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ADR-018 | ESLint for linting, Prettier for formatting                                                                                                                                                                                                        | Accepted                   | The standard, well-documented pair. ESLint also enforces the import rules from section 2: no Tauri outside `src/platform`, no React or Tauri in core                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ADR-019 | Deleting moves to the system trash through one custom Rust command (`move_to_trash`, the `trash` crate)                                                                                                                                            | Amended by ADR-031         | No official Tauri plugin has a trash. A deleted note must be recoverable, and a trash folder inside the vault would be synced and indexed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ADR-020 | Files dropped from outside the vault are copied in by a custom Rust command (`import_file`)                                                                                                                                                        | Accepted                   | On Linux the WebView gives a dropped file as a path, not as content, and the `fs` plugin may not read outside the opened folders. The command only writes new files inside an opened folder                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ADR-021 | The SQL of the index lives in the core; the platform provides only `SqlDatabases` (open, execute, select)                                                                                                                                          | Accepted                   | The schema and queries are the riskiest part of the index and must be tested; in the core they run on Bun's SQLite in `bun test`. The engine stays replaceable behind `IndexStore`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ADR-022 | fuzzysort for fuzzy matching in the quick switcher and the command palette                                                                                                                                                                         | Accepted                   | Small, no dependencies, no DOM or Node APIs, so it runs in the core. Gives the matched letters for highlights. 10,000 titles match well within 16 ms                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ADR-023 | The app draws its own title bar: no system frame, window buttons in the row of tabs, rounded corners                                                                                                                                               | Trial                      | One row less, as in VS Code and Obsidian. Needs no Rust: Tauri drag regions and window API. Undone if resizing or the look suffers on Linux                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ADR-024 | Base UI (`@base-ui/react`) for components with complex behavior, added with the first one that needs it                                                                                                                                            | Accepted                   | Menus, tooltips and settings controls need focus, keys and placement done right. Unstyled, so Tailwind styles it. What works natively stays; editor widgets are DOM, not React                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ADR-025 | Interface texts in our own typed dictionaries (`src/features/i18n`), no i18n library; English and Russian                                                                                                                                          | Accepted                   | Two languages need lookup, values put in and plurals (Intl.PluralRules), not a library. Types catch a missing key. Core errors the user can meet are a `VaultError` with a code and a subject; the interface translates the code (`errorText`), the English message stays for logs                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ADR-026 | `yaml` (eemeli/yaml) reads the frontmatter, with the core schema; YAML that does not parse gives nothing                                                                                                                                           | Accepted                   | No dependencies, no DOM or Node APIs, so it runs in the core and the worker. Keeps errors instead of throwing, so a typo never stops a note from being indexed. The core schema reads no dates, so values stay plain JSON                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ADR-027 | Spell checking in Linux is turned on in the WebKitGTK web context at start, for English and Russian (`src-tauri/src/lib.rs`)                                                                                                                       | Withdrawn                  | WebKitGTK checks no spelling until its context allows it, and Tauri leaves it off. A few lines in `setup`, no command. The editor setting then switches the `spellcheck` attribute; dictionaries come from the system. Taken out of the app, back among the ideas                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ADR-028 | The startup scan lists every note with its size and time in one custom Rust command (`list_notes`)                                                                                                                                                 | Accepted                   | The `fs` plugin needs one call across the bridge per file for them: 1.5 s for 10,000 notes, past the 1 s budget of a start. The first candidate named in section 7. Behind `FileSystem.listNotes`, with a fake for the tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ADR-029 | Writes to the index run in transactions, through a custom Rust command (`sql_batch`) on the pools of the `sql` plugin                                                                                                                              | Accepted                   | The plugin has no transactions: each statement is a commit and waits for the disk. A first index of 10,000 notes made about 1,000 commits and waited 9 s of 14 on writes. The plugin shares its pools as Tauri state for this. Behind `SqlDatabase.batch`, with a fake for the tests                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ADR-030 | sigma.js 4 draws the graph; Canvas 2D where WebGL 2 is missing                                                                                                                                                                                     | Accepted                   | Measured in the app, WebKitGTK on the author's Linux machine, 10,000 notes: sigma.js 51.9 frames per second (p95 24 ms), Pixi.js 28.2 (51 ms), Canvas 2D 0.8. Hover states, labels, size and color are built into sigma.js; Pixi.js needs them by hand. Behind `GraphRenderer`                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ADR-031 | Deleting moves to a trash inside the vault, `.carbon/trash`, or to the system trash by a setting; drafts live in `.carbon/drafts`, indexed but out of the file tree                                                                                | Accepted                   | Deleted notes are restored from inside Carbon, on any system. The system trash stays (ADR-019): as a setting for deleting, and for what leaves the vault trash, so emptying it need not be final. The trash is hidden, so neither indexed nor in the tree; unlike the system trash, sync tools carry it, which is accepted. Drafts are notes that are not ready for the vault yet: kept out of the tree, still searchable and linkable                                                                                                                                                                                                                                                                                 |
| ADR-032 | The official `log` plugin writes the log file, `carbon.log` in the log folder of the app; the features write through `src/features/log`, errors shown to the user are logged in full by `errorText`                                                | Accepted                   | Errors in a release build had nowhere to go but a console nobody sees. An official plugin, no custom Rust; two files of 1 MB at most. The features stay free of Tauri: the app gives the log its sink at start                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ADR-033 | End-to-end tests drive the debug build through `tauri-driver` with a small WebDriver client of our own (`test/e2e/webdriver.ts`), run by `bun test`                                                                                                | Accepted                   | The real WebKitGTK, plugins and file system, where bugs of the browser stand-in hide. The few calls needed fit in one file; WebdriverIO would bring a second test runner and many packages. Linux only, as `tauri-driver` on WebKitWebDriver; Windows can be added with its driver                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ADR-032 | Every dialog is a Base UI `Dialog` (`AppDialog`), not a native modal `<dialog>`                                                                                                                                                                    | Accepted                   | A modal `<dialog>` makes the whole page inert, the window buttons with it: with the palette open the window could not be minimized or closed. Base UI keeps the focus inside and closes on Escape as well, and its backdrop starts below the top row, so the window buttons stay in reach while the panel buttons wait                                                                                                                                                                                                                                                                                                                                                                                                 |
| ADR-034 | Updates come through the official `updater` plugin from the GitHub releases: `latest.json` of the latest release, packages signed with a key of the project. The app checks at start (a setting turns it off) and asks before installing           | Accepted                   | An official plugin and the release workflow already in place; tauri-action writes `latest.json`. The signature, apart from code signing, keeps a changed package out. The AppImage and the Windows installer replace themselves, a deb installs through `pkexec`. Releases are no longer pre-releases, which `releases/latest` skips. The unsaved edits are written before the app closes for the update                                                                                                                                                                                                                                                                                                               |
| ADR-035 | The font settings offer every font family of the system, listed by a custom Rust command (`list_fonts`, the `fontdb` crate)                                                                                                                        | Accepted                   | The WebView cannot list the fonts: `queryLocalFonts` is in Chromium only, and a name typed in is hard to get right. `fontdb` is pure Rust and reads the font folders itself, those of fontconfig on Linux; about 1.5 s for 3,000 faces, so it runs once a run, off the main thread, as the Fonts group first opens. A setting stores a family as `family:` and its name                                                                                                                                                                                                                                                                                                                                                |
| ADR-036 | A base layer of components (`src/ui/`): every icon a component, menus, dialogs and buttons built once, the layers checked by ESLint                                                                                                                | Accepted                   | The same `<svg>` frame was written in some fifty places and menu, dialog and button classes were copied between features, so a change of look meant a search across the app. Base components keep the look in one place, and a lint rule keeps them free of features and features free of the shell. Inline SVG components, not an icon font or a library: the icons are our own drawings, tree-shaken and themed by `currentColor`.                                                                                                                                                                                                                                                                                   |
| ADR-037 | Every save of a note keeps a version in a history database of the core, outside the vault: one version gathers the edits of a few minutes, older ones are thinned out; the app shows them in the right panel and a version as a diff over its note | Accepted                   | Recovers what was overwritten, by the user, another program or a sync tool, without git. `Notes.write` already reads the text it replaces, so the history gets the text before a save for free; a change from outside is kept for a note that has a history. Thinning: all of a day, one an hour for a week, one a day up to 30 days by a setting; named versions stay. Texts are kept whole, notes are small. The diff is `@codemirror/merge` in a read-only editor laid over the note, which stays mounted, so a version put back goes into the open editors. Compared with the note as it is now, each changed part has a button that puts it back alone (`rejectChunk` of the merge view, then saved as a restore) |
| ADR-038 | KaTeX draws formulas (`$…$`, `$$…$$`), loaded when a note first shows one; the grammar for them is ours, as for the rest of what Carbon adds to Markdown (`noteMarkdown`)                                                                          |
| ADR-039 | Mermaid draws code blocks of `mermaid`, loaded when a note first shows one, with the colors of the app; one that would load pictures from the web is not drawn unless the setting for web images is on                                             |
| ADR-040 | Hunspell, compiled to WebAssembly, checks spelling in a worker, with an English, a Polish and a Russian dictionary that come with the app (`hunspell-wasm`, `dictionary-en`, `dictionary-pl`, `dictionary-ru`)                                     | Accepted                   | The check of the WebView (ADR-027) gives a page no suggestions for the menu of the app and depends on the dictionaries of the system. It adds about 10 MB to the app, read only once spelling is turned on; off by default. A word is checked by the dictionaries of its alphabet that are on, and is right if one of them knows it; Polish is off at first, as it would let some slips in English through. Licenses are in `public/licenses/spelling.txt`                                                                                                                                                                                                                                                             |
| ADR-041 | PDF files are shown with pdf.js (`pdfjs-dist`, its `legacy` build) and a small viewer of our own                                                                                                                                                   | Accepted                   | WebKitGTK and WebView2 show PDF differently or not at all inside a page. The viewer that comes with pdf.js brings 170 KB of styles with global names and tools the app does not need. The legacy build runs in older WebKitGTK                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## 13. Open questions

1. **Index engine.** Resolved in M0: SQLite with FTS5 through the `sql` plugin (ADR-009, measurements in section 7). An in-memory index stays possible behind `IndexStore` but is not planned. The SQL lives in the core (ADR-021).
2. **Graph renderer.** Resolved in M5: sigma.js (ADR-030, measurements in section 8). Canvas 2D stays only where WebGL 2 is missing.
3. **State management.** Zustand or plain React context plus a query cache.
4. **Stable note IDs.** Path-based identity is simple but loses links on external renames. Option: detect renames by content hash.
5. **Native hot paths.** At what measured numbers is it worth adding a Rust command (see section 7)?
6. **Income model.** The app stays free under MIT. Optional paid services (hosted sync, publishing) are an idea, not a plan.
7. **Test runner.** `bun test` or Vitest. The core is plain TypeScript and runs on `bun test` today. Vitest may suit UI tests better: its browser mode runs CodeMirror in a real engine, and it reuses the Vite config. Options: keep `bun test` everywhere, use Vitest only for `src/`, or move everything to Vitest. The test APIs are nearly identical, so switching later is cheap.
8. **Clipboard through the WebView.** Cut, copy and paste in the note menu use the `clipboard-manager` plugin (`arboard`), since the WebView cannot read the clipboard by default. On GNOME, which has neither `ext-data-control` nor `wlr-data-control`, `arboard` falls back to the X11 clipboard through XWayland and logs a warning at start; any plugin that reaches the clipboard from outside the window does the same. Option: `enable_clipboard_access()` on the webview (wry's `set_javascript_can_access_clipboard`), so the menu runs `document.execCommand("cut" | "copy" | "paste")` as the keys do, through GTK and natively on Wayland; CodeMirror's own paste handler would then paste images from the menu too, and the plugin could go. The cost: the setting is not in `tauri.conf.json`, so the main window would be built in `setup` in Rust (about five lines, not a command). Not yet checked that `execCommand("paste")` works with it in WebKitGTK: try it in the real app before removing the plugin.
9. **The date a note was made.** The tooltip of a row in the file tree shows when a file was made and last changed, as the file system keeps them (`Vault.info`, from `stat`: `birthtime` and `mtime`). For a note saved in Carbon the date it was made is wrong: an atomic write (section 5) writes a temp file and renames it over the note, so the system sees a new file, and both dates become the time of the last save. Obsidian, which saves the same way, shows the same. A file only changed by programs that write in place keeps its date, and so does one renamed or moved in Carbon. Options, none taken yet:
   - **Keep the dates in the vault**, in `.carbon/created.json`: taken from the system before the first save of a note, as a note is made, or at its first look, and moved and dropped as notes move and go. Tried and dropped: one more file to keep right, a date lost for a note moved by another program, and for notes saved before it, the date of their last save is all there is.
   - **Write in place, the temp file as a backup**: write the temp file as now, then write the same text over the note itself, then delete the temp file. The file stays the same one, so the system keeps its date, and its permissions, extended attributes and hard links too. The write over the note is not atomic: a crash then leaves it cut short or empty. So opening a vault must find temp files left by the notes and put them back; the hash of the text in the name of a temp file tells a whole one from a cut one. The vault then sees its own save as a change to the file, not a new file in its place (`OwnChanges`). Writing only the part that changed saves nothing: an edit shifts every byte after it, and notes are small. Replaces the atomic write decision of section 5.
   - **Give the new file the dates of the old one**: not possible on Linux, which has no call to set the time a file was made (`btime` is read-only); only the time it was changed and read can be set. Windows can (`SetFileTime`), and NTFS may already do it on its own: a file made under the name of one deleted or renamed away within about 15 seconds takes its date (file tunneling). Not checked in Carbon. It would also take Rust of our own.
