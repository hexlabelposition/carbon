import { Emitter } from "../events";
import { Indexer } from "../index/indexer";
import type { ScanResult, ScanWaits } from "../index/scan";
import { IndexStore } from "../index/index-store";
import { Graph } from "../links/graph";
import { Links } from "../links/links";
import { LinkRewriter } from "../links/rename";
import { inlineParser } from "../parser/parse-files";
import { Search } from "../search/search";
import { Tags } from "../tags/tags";
import { Properties } from "../properties/properties";
import { Attachments } from "./attachments";
import { Composer } from "./composer";
import { DailyNotes } from "./daily-notes";
import { Templates } from "./templates";
import type { Platform } from "../platform";
import type { NotePath } from "../types";
import { Folders } from "./folders";
import { Notes } from "./notes";
import { OwnChanges } from "./own-changes";
import {
  checkVaultName,
  DRAFTS_FOLDER,
  isVaultPath,
  normalizeRoot,
  resolveInVault,
} from "./path";
import { Bookmarks } from "./bookmarks";
import { vaultId } from "./config";
import { VaultTrash } from "./trash";
import { scanTree, type TreeNode } from "./tree";
import { VaultWatch, type VaultChange } from "./watch";
import { VaultError } from "../errors";
import { NoteHistory } from "../history/note-history";
import { contentHash } from "../util/hash";

/** When a file was last changed and made, as `Vault.fileTimes` gives it. */
export interface FileTimes {
  /** Milliseconds since the epoch. */
  modified: number;
  /** `null` where the system does not keep it. */
  created: number | null;
}

/** Files whose times are asked for at once, besides the notes. */
const STAT_CONCURRENCY = 32;

/** A file or folder of the vault, as `Vault.info` tells of it. */
export interface EntryInfo {
  kind: "file" | "dir";
  /** Size in bytes. */
  size: number;
  /** When it was last changed and made, milliseconds since the epoch. */
  modified: number;
  created: number | null;
}

/** Where the index of an open vault is; see `Vault.indexStatus`. */
export type IndexStatus =
  /**
   * The startup scan is running: `done` of `total` new and changed notes
   * are indexed. `total` is `null` until the scan has counted them.
   */
  | { state: "scanning"; done: number; total: number | null }
  /**
   * The startup scan is done; later changes are indexed as they come. It
   * found `notes` notes and indexed the `indexed` new and changed ones,
   * `ms` milliseconds after the index began to open, and was done at
   * `doneAt` (`Date.now()`): for measuring the budgets (C-602).
   */
  | {
      state: "ready";
      notes: number;
      indexed: number;
      ms: number;
      doneAt: number;
      /** Where the scan waited (`ScanWaits`). */
      waits: ScanWaits;
    }
  /** The index could not be opened or scanned; the notes work without it. */
  | { state: "failed"; error: unknown };

export interface VaultEvents {
  /**
   * A note, another file or a folder was added, changed or removed by
   * something other than this vault object: another program, a sync tool.
   */
  changed: VaultChange;
  /**
   * The startup scan indexed another batch: `done` of `total` new and
   * changed notes. The first one, with `done` 0, comes once they are
   * counted.
   */
  "index:progress": { done: number; total: number };
  /** The startup scan is done. Not sent if it fails: see `indexStatus`. */
  "index:ready": undefined;
  /**
   * After the startup scan, the index took in notes that were saved,
   * created, moved or deleted, here or by other programs. Answers from
   * `links` may differ now.
   */
  "index:updated": undefined;
  /** An open note changed on disk while it has unsaved edits. */
  conflict: { path: NotePath };
  /**
   * This vault object rewrote a note on its own, not for its editor: the
   * links in it to a note that moved, or a tag that was renamed. An editor
   * that shows the note reads it again, as after a change by another
   * program.
   */
  rewritten: { path: NotePath };
  /**
   * This vault object added, moved or deleted a note, file or folder, so
   * `tree()` now gives another result. Together with `changed`, which
   * covers everyone else, it tells when to list the vault again.
   */
  tree: undefined;
  /** The trash got, gave back or dropped something: `trash.list()` differs. */
  trash: undefined;
  /** The bookmarks changed: `bookmarks.list()` differs. */
  bookmarks: undefined;
  /** The versions of a note changed: `history.list(path)` differs. */
  history: { path: NotePath };
}

export interface VaultOptions {
  /**
   * How long the vault must be quiet before outside changes are reported,
   * in milliseconds. Editors and sync tools touch a file several times per
   * save; the delay turns each burst into one event.
   */
  changeDelayMs?: number;
  /**
   * The history of the notes starts empty, and is kept in the app cache
   * by the path of the vault, not in the app data by its id: for a vault
   * made afresh each time, as the sandbox.
   */
  temporaryHistory?: boolean;
}

const DEFAULT_CHANGE_DELAY_MS = 100;

/**
 * The single entry point for the UI (ARCHITECTURE.md, section 6).
 */
export class Vault {
  /** Absolute path of the vault folder, `/` separated. */
  readonly root: string;
  readonly notes: Notes;
  readonly folders: Folders;
  readonly attachments: Attachments;
  /** One note a day, named by its date. */
  readonly dailyNotes: DailyNotes;
  /** Notes that others start from, in a folder of their own. */
  readonly templates: Templates;
  /** Moves a part of a note to another, and merges two notes. */
  readonly composer: Composer;
  readonly links: Links;
  readonly search: Search;
  readonly tags: Tags;
  readonly properties: Properties;
  readonly graph: Graph;
  /** Deleted notes, files and folders, until restored or emptied. */
  readonly trash: VaultTrash;
  /** The notes and files marked as bookmarks. */
  readonly bookmarks: Bookmarks;
  /** Earlier versions of the notes, kept as they are saved. */
  readonly history: NoteHistory;

  private readonly platform: Platform;
  private vaultId = "";
  private readonly emitter = new Emitter<VaultEvents>();
  private readonly watch: VaultWatch;
  private isWatching = false;
  private cachedTree: Promise<TreeNode[]> | null = null;
  private cachedDrafts: Promise<TreeNode[]> | null = null;
  private closed = false;
  /** Thins out the history a while after the vault opens. */
  private thinTimer: ReturnType<typeof setTimeout> | undefined;
  /** Keeps the index up to date, once it is open. */
  private indexer: Indexer | null = null;
  /** The index, once `startIndexing` has started to open it. */
  private store: Promise<IndexStore> | null = null;
  private status: IndexStatus = { state: "scanning", done: 0, total: null };
  /** Opening the index and the startup scan; see `indexed()`. */
  private indexing: Promise<void> = Promise.resolve();

  private constructor(
    root: string,
    platform: Platform,
    delayMs: number,
    temporaryHistory: boolean,
  ) {
    const { fs, watcher, trash: systemTrash } = platform;
    const forgetTree = () => {
      this.cachedTree = null;
      this.cachedDrafts = null;
    };
    const own = new OwnChanges(
      fs,
      () => {
        forgetTree();
        this.emitter.emit("tree", undefined);
      },
      (path) => {
        const relative = path.slice(root.length + 1);
        // The trash and the rest of `.carbon` are not indexed.
        if (isVaultPath(relative)) this.indexer?.touched(relative);
      },
    );
    const trash = new VaultTrash({
      root,
      fs,
      own,
      systemTrash,
      onChange: () => this.emitter.emit("trash", undefined),
    });
    this.trash = trash;
    const bookmarks = new Bookmarks({
      root,
      fs,
      onChange: () => this.emitter.emit("bookmarks", undefined),
    });
    this.bookmarks = bookmarks;

    this.root = root;
    this.platform = platform;
    const history = new NoteHistory({
      open: () =>
        temporaryHistory
          ? platform.sql.open(historyFileName(root), "cache")
          : platform.sql.open(historyFileName(this.vaultId), "data"),
      fresh: temporaryHistory,
      read: (path) => this.notes.read(path),
      onChange: (path) => this.emitter.emit("history", { path }),
    });
    this.history = history;
    const caughtUp = async () => {
      await this.indexed();
      if (this.store === null)
        throw new VaultError("indexNotOpen", "", "The index is not open");
      return this.store;
    };
    /** `Notes.write` for a note the vault changes on its own. */
    const rewrite = async (path: NotePath, text: string, baseHash: string) => {
      const hash = await this.notes.write(path, text, baseHash, "rewrite");
      this.emitter.emit("rewritten", { path });
      return hash;
    };
    const rewriter = new LinkRewriter({
      index: caughtUp,
      read: (path) => this.notes.read(path),
      write: rewrite,
    });
    const context = { root, fs, trash, systemTrash, bookmarks, own, history };
    this.notes = new Notes(context, rewriter, (path) =>
      this.templates.newNoteText(path, new Date()),
    );
    this.folders = new Folders(context, rewriter);
    this.attachments = new Attachments(context);
    this.templates = new Templates(context, this.notes);
    this.composer = new Composer({
      notes: this.notes,
      links: rewriter,
      write: rewrite,
    });
    this.dailyNotes = new DailyNotes(context, this.notes, this.templates);
    const index = () =>
      this.store ??
      Promise.reject(
        new VaultError("indexNotOpen", "", "The index is not open"),
      );
    this.links = new Links({
      index,
      caughtUp,
      createNote: (path) => this.notes.create(path),
      newNotePath: (name, current) => this.notes.newNotePath(name, current),
      read: (path) => this.notes.read(path),
      write: (path, text, baseHash) => this.notes.write(path, text, baseHash),
      rewrite,
    });
    this.search = new Search({
      index,
      read: (path) => this.notes.read(path),
      tree: () => this.tree(),
    });
    this.tags = new Tags({
      index,
      caughtUp,
      read: (path) => this.notes.read(path),
      write: rewrite,
    });
    this.properties = new Properties({
      index,
      caughtUp,
      read: (path) => this.notes.read(path),
      write: rewrite,
    });
    this.graph = new Graph({ index });
    this.watch = new VaultWatch({
      root,
      fs,
      watcher,
      own,
      delayMs,
      onActivity: forgetTree,
      onChange: (change) => {
        this.indexer?.touched(change.path);
        if (change.kind === "changed") history.changedOutside(change.path);
        this.emitter.emit("changed", change);
      },
    });
  }

  /**
   * Opens a folder as a vault and starts watching it. If watching cannot
   * start, the vault still opens: see `watching`.
   */
  static async open(
    root: string,
    platform: Platform,
    options: VaultOptions = {},
  ): Promise<Vault> {
    const normalized = normalizeRoot(root);
    // Moved or deleted since it was last open: a clear error, not the one
    // of the file system.
    if (!(await platform.fs.exists(normalized))) {
      throw new VaultError(
        "vaultMissing",
        normalized,
        `No vault folder at ${normalized}`,
      );
    }
    const stat = await platform.fs.stat(normalized);
    if (stat.kind !== "dir") {
      throw new VaultError(
        "notAFolder",
        normalized,
        `Vault root is not a folder: ${normalized}`,
      );
    }
    const vault = new Vault(
      normalized,
      platform,
      options.changeDelayMs ?? DEFAULT_CHANGE_DELAY_MS,
      options.temporaryHistory ?? false,
    );
    try {
      // Where the vault settings, the drafts and the trash live (4.1). The
      // drafts folder is made too, so notes can be moved into it.
      await platform.fs.mkdir(`${normalized}/${DRAFTS_FOLDER}`);
    } catch {
      // A vault on a read-only drive still opens, to be read.
    }
    vault.vaultId = await vaultId(normalized, platform.fs);
    try {
      await vault.watch.start();
      vault.isWatching = true;
    } catch {
      // Without a watcher the vault works, it only cannot see outside
      // changes. The UI can tell the user through `watching`.
    }
    vault.startIndexing();
    // Versions kept too long, once the vault is open: not in its way.
    vault.thinTimer = setTimeout(() => void vault.history.thinAll(), 10_000);
    return vault;
  }

  /**
   * Creates the folder `name` inside the folder `parent` and opens it as a
   * new, empty vault. Rejects if the name is not a valid folder name (see
   * `checkVaultName`) or something with that name already exists.
   */
  static async create(
    parent: string,
    name: string,
    platform: Platform,
    options: VaultOptions = {},
  ): Promise<Vault> {
    checkVaultName(name);
    // Not `normalizeRoot(parent)`: a drive root such as "/" or "C:/" is a
    // fine place for a vault folder, though it is not a vault itself.
    const folder = parent.replaceAll("\\", "/").replace(/\/+$/, "");
    const root = normalizeRoot(`${folder}/${name}`);
    if (await platform.fs.exists(root)) {
      throw new VaultError("alreadyExists", root, `Already exists: ${root}`);
    }
    await platform.fs.mkdir(root);
    return Vault.open(root, platform, options);
  }

  /**
   * The id of the vault, kept in `.carbon/config.json`: it stays when the
   * folder is moved or renamed (see `vaultId`).
   */
  get id(): string {
    return this.vaultId;
  }

  /**
   * Whether outside changes are noticed. False if the platform could not
   * watch the folder, and after `close()`.
   */
  get watching(): boolean {
    return this.isWatching;
  }

  /**
   * The folders and files of the vault, without hidden ones. Treat the
   * result as read-only: while the vault is watched, the tree is listed
   * once and reused until something changes.
   */
  tree(): Promise<TreeNode[]> {
    const { fs } = this.platform;
    // Without a watcher nothing would say when the cache is stale.
    if (!this.isWatching) return scanTree(fs, this.root);
    this.cachedTree ??= scanTree(fs, this.root);
    return this.cachedTree;
  }

  /**
   * What the file system tells of a file or folder of the vault, as the
   * tooltip of its row shows: its size, and when it was changed and made.
   * `created` is as the system keeps it, `null` for a folder and where it
   * keeps none. A save writes a new file over the note (`writeTextAtomic`),
   * so for a note saved since it is made it is the time of the last save,
   * as other apps that save that way show it too. Rejects if nothing is at
   * `path`.
   */
  async info(path: NotePath): Promise<EntryInfo> {
    const stat = await this.platform.fs.stat(resolveInVault(this.root, path));
    return {
      kind: stat.kind,
      size: stat.size,
      modified: stat.mtime,
      created: stat.kind === "file" ? (stat.birthtime ?? null) : null,
    };
  }

  /**
   * When every file of the vault, or with `drafts` of the drafts, was
   * last changed and made, by its path relative to the vault root: to
   * sort the file tree by them. The notes come in one call
   * (`listNotes`); the other files, as images, are asked for one by one,
   * so they should be few. A file gone meanwhile is left out. The times
   * are those of the file system, as for `info`.
   */
  async fileTimes(drafts = false): Promise<Map<string, FileTimes>> {
    const { fs } = this.platform;
    const times = new Map<string, FileTimes>();
    const folder = drafts ? `${this.root}/${DRAFTS_FOLDER}` : this.root;
    const prefix = drafts ? `${DRAFTS_FOLDER}/` : "";
    const [tree, notes] = await Promise.all([
      drafts ? this.drafts() : this.tree(),
      fs.listNotes(folder).catch(() => []),
    ]);
    for (const note of notes) {
      times.set(prefix + note.path, {
        modified: note.mtime,
        created: note.birthtime ?? null,
      });
    }
    const others: string[] = [];
    const walk = (nodes: readonly TreeNode[]) => {
      for (const node of nodes) {
        if (node.kind === "folder") walk(node.children);
        else if (!times.has(node.path)) others.push(node.path);
      }
    };
    walk(tree);
    for (let at = 0; at < others.length; at += STAT_CONCURRENCY) {
      const batch = others.slice(at, at + STAT_CONCURRENCY);
      const stats = await Promise.all(
        batch.map((path) =>
          fs.stat(resolveInVault(this.root, path)).catch(() => null),
        ),
      );
      stats.forEach((stat, i) => {
        if (stat === null) return;
        times.set(batch[i], {
          modified: stat.mtime,
          created: stat.birthtime ?? null,
        });
      });
    }
    return times;
  }

  /**
   * The drafts (ADR-031): the tree of `DRAFTS_FOLDER`, which `tree()`
   * leaves out, with paths relative to the vault root. Empty while the
   * folder does not exist. Cached as `tree()` is.
   */
  drafts(): Promise<TreeNode[]> {
    const { fs } = this.platform;
    if (!this.isWatching) return scanTree(fs, this.root, DRAFTS_FOLDER);
    this.cachedDrafts ??= scanTree(fs, this.root, DRAFTS_FOLDER);
    return this.cachedDrafts;
  }

  /**
   * Resolves when the index has caught up with the vault: the startup scan
   * and every change seen so far are in it. Rejects if the index could not
   * be opened or the startup scan failed; the notes work without it.
   */
  async indexed(): Promise<void> {
    await this.indexing;
    await this.indexer?.idle();
  }

  /**
   * Where the index is now. The scan starts while `open` resolves, so
   * events can come before anyone listens: read this after subscribing to
   * `index:progress` and `index:ready`.
   */
  get indexStatus(): IndexStatus {
    return this.status;
  }

  /** Subscribes to a vault event. Returns a function that unsubscribes. */
  on<K extends keyof VaultEvents>(
    event: K,
    listener: (payload: VaultEvents[K]) => void,
  ): () => void {
    return this.emitter.on(event, listener);
  }

  /**
   * Opens the index and runs the startup scan in the background: the vault
   * is usable at once, and the index catches up (ARCHITECTURE.md, 5).
   */
  private startIndexing(): void {
    const { platform, root } = this;
    const started = Date.now();
    this.store = IndexStore.open(platform, root);
    // A failure is reported by `indexed()` and the queries, not here.
    this.store.catch(() => {});
    this.indexing = this.store
      .then(async (store): Promise<ScanResult | undefined> => {
        if (this.closed) {
          await store.close();
          return undefined;
        }
        // At once, so no change made from now on is missed: a change made
        // before is seen by the scan.
        this.indexer = new Indexer({
          fs: platform.fs,
          root,
          store,
          parser: platform.parser ?? inlineParser,
          onUpdated: () => {
            this.search.indexChanged();
            this.emitter.emit("index:updated", undefined);
          },
        });
        // The aliases the index kept from the last time, before the scan.
        this.search.indexChanged();
        return this.indexer.scan((progress) => {
          this.status = { state: "scanning", ...progress };
          this.emitter.emit("index:progress", progress);
        });
      })
      .then(
        (scan) => {
          if (this.closed || scan === undefined) return;
          const doneAt = Date.now();
          this.status = {
            state: "ready",
            notes: scan.notes,
            indexed: scan.indexed,
            ms: doneAt - started,
            doneAt,
            waits: scan.waits,
          };
          this.search.indexChanged();
          this.emitter.emit("index:ready", undefined);
        },
        (error: unknown) => {
          this.status = { state: "failed", error };
          throw error;
        },
      );
    // A failure is reported through `indexed()`, not as an unhandled one.
    this.indexing.catch(() => {});
  }

  close(): void {
    this.closed = true;
    this.watch.stop();
    this.isWatching = false;
    this.cachedTree = null;
    this.cachedDrafts = null;
    this.emitter.clear();
    void this.indexer?.close().catch(() => {});
    clearTimeout(this.thinTimer);
    void this.history.close().catch(() => {});
    this.indexer = null;
    this.store = null;
  }
}

/**
 * The database of the history of the vault with the id `key`, in the app
 * data directory: by the id, not the path, so it stays the vault's when
 * the folder is moved. A temporary history is by the path, in the cache.
 */
export function historyFileName(key: string): string {
  return `history-${contentHash(key).slice(0, 16)}.db`;
}
