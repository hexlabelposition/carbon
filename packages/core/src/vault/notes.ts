import type { LinkRewriter, LinkUpdate } from "../links/rename";
import type { NotePath } from "../types";
import type { VersionSource } from "../history/note-history";
import { contentHash } from "../util/hash";
import {
  copyEntry,
  deleteEntry,
  expectFree,
  makeFolders,
  moveEntry,
  type DeleteOptions,
  type VaultContext,
} from "./entries";
import { parentOf, resolveInVault, resolveNewInVault } from "./path";
import { VaultError } from "../errors";
import { takeCursor } from "./templates";
import { CONFIG_FILE, readVaultConfig, writeVaultConfig } from "./config";
import {
  DEFAULT_NEW_NOTE_LOCATION,
  NEW_NOTES_KEY,
  newNoteFolder,
  parseNewNoteLocation,
  placeNewNote,
  type NewNoteLocation,
} from "./new-notes";

/**
 * A write was rejected because the note on disk is not the version the
 * caller started from: it was changed, deleted or created by someone else.
 */
export class WriteConflictError extends VaultError {
  constructor(readonly path: NotePath) {
    super("writeConflict", path, `Changed on disk since it was read: ${path}`);
    this.name = "WriteConflictError";
  }
}

/**
 * Notes of a vault. Paths are relative to the vault root. The same methods
 * work for other files in the vault, such as images.
 */
export class Notes {
  /** The text a new note starts with, unless `create` is given one. */
  private newNoteText: (path: NotePath) => string = () => "";

  constructor(
    private readonly context: VaultContext,
    private readonly links: LinkRewriter,
    /** The text of the template of new notes (`Templates.newNoteText`). */
    private readonly templateText: (
      path: NotePath,
    ) => Promise<string | undefined>,
  ) {}

  /**
   * Sets the text a new note starts with, by its path, such as its name
   * as a heading: for every note `create` makes without a text, also one
   * a link creates. Empty until set. The template of new notes, when there
   * is one, goes in its place.
   */
  setNewNoteText(make: (path: NotePath) => string): void {
    this.newNoteText = make;
  }

  /**
   * The text a new note at `path` starts with (`setNewNoteText`): a note
   * that has only this is as yet untouched.
   */
  startText(path: NotePath): string {
    return this.newNoteText(path);
  }

  /** Reads the text of a note. */
  async read(path: NotePath): Promise<string> {
    const { root, fs } = this.context;
    return fs.readText(resolveInVault(root, path));
  }

  /**
   * Saves the text of a note, unless the note changed on disk since the
   * caller last saw it.
   *
   * `baseHash` is the `contentHash` of the text the caller started from: the
   * text it read, or the hash its previous `write` returned. `null` means the
   * caller expects no file at `path`, and the note is created; the folder
   * must already exist. If the disk holds something else, nothing is written
   * and the call rejects with a `WriteConflictError`.
   *
   * The write is atomic: after a crash the file holds either the old text or
   * the new one, never a part of it. Resolves with the hash of `content`,
   * the base for the next write.
   *
   * The history of the note keeps the text, as made by `source`.
   */
  async write(
    path: NotePath,
    content: string,
    baseHash: string | null,
    source: VersionSource = "edit",
  ): Promise<string> {
    const { root, fs, own, history } = this.context;
    const target = resolveInVault(root, path);
    const hash = contentHash(content);
    // Another program can still change the file between this check and the
    // rename below. The file system has no compare-and-swap, so that window
    // cannot be closed, only kept short.
    const before = (await fs.exists(target)) ? await fs.readText(target) : null;
    const onDisk = before === null ? null : contentHash(before);
    if (onDisk !== baseHash) {
      // The disk already holds exactly this text, for example a sync tool
      // brought the same edit from another device. There is nothing to lose.
      if (onDisk === hash) return hash;
      throw new WriteConflictError(path);
    }
    await fs.writeTextAtomic(target, content);
    await own.wrote(target, onDisk !== null);
    history.wrote(path.replaceAll("\\", "/"), before, content, source);
    return hash;
  }

  /**
   * Where a new note goes when no folder is chosen for it, as
   * `.carbon/config.json` says: read each time, so a change made by hand
   * or on another device counts at once.
   */
  async newNoteLocation(): Promise<NewNoteLocation> {
    const config = await readVaultConfig(this.context.root, this.context.fs);
    return (
      parseNewNoteLocation(config[NEW_NOTES_KEY]) ?? DEFAULT_NEW_NOTE_LOCATION
    );
  }

  /** Sets where new notes go, in `.carbon/config.json`. */
  async setNewNoteLocation(location: NewNoteLocation): Promise<void> {
    const { root, fs, own } = this.context;
    await writeVaultConfig(root, fs, NEW_NOTES_KEY, location);
    await own.wrote(`${root}/${CONFIG_FILE}`);
  }

  /**
   * The folder a new note goes to when none is chosen for it, made while
   * the note `current` is open ("" for the root), as `newNoteLocation`.
   */
  async newNoteFolder(current?: NotePath | null): Promise<string> {
    return newNoteFolder(await this.newNoteLocation(), current);
  }

  /**
   * The path for a new note named `name` (as "Idea.md") with no folder
   * chosen for it: in `newNoteFolder`. A name with folders of its own
   * stays as it is.
   */
  async newNotePath(
    name: NotePath,
    current?: NotePath | null,
  ): Promise<NotePath> {
    if (name.includes("/")) return name;
    return placeNewNote(name, await this.newNoteFolder(current));
  }

  /**
   * Creates a new note, with its folders if they are missing. Rejects if
   * something already exists at `path`. Without `content` it starts from
   * the template of new notes, or else with the text `setNewNoteText`
   * gives. Resolves with where the cursor goes: the `{{cursor}}` of that
   * template, `undefined` without one.
   */
  async create(path: NotePath, content?: string): Promise<number | undefined> {
    const { root, fs, own } = this.context;
    const target = resolveNewInVault(root, path);
    await expectFree(this.context, path);
    let cursor: number | undefined;
    if (content === undefined) {
      const template = await this.templateText(path);
      if (template === undefined) content = this.newNoteText(path);
      else {
        const taken = takeCursor(template);
        content = taken.text;
        cursor = taken.cursor ?? undefined;
      }
    }
    await makeFolders(this.context, parentOf(target));
    await fs.writeTextAtomic(target, content);
    await own.wrote(target);
    return cursor;
  }

  /**
   * Copies a note, or another file, to `to`. Rejects if the target is
   * taken or its folder does not exist. Links in the copy stay as written.
   */
  async copy(from: NotePath, to: NotePath): Promise<void> {
    await copyEntry(this.context, from, to, "file");
  }

  /**
   * Renames a note or moves it to another folder, and rewrites the links
   * that pointed to it (see `LinkRewriter`). Rejects if the target is
   * taken or its folder does not exist. Waits for the index to catch up
   * first: the links are found through it.
   */
  async rename(from: NotePath, to: NotePath): Promise<LinkUpdate> {
    const rewrite = await this.links.prepare(from, to, "file");
    await moveEntry(this.context, from, to, "file");
    return rewrite.apply();
  }

  /**
   * Deletes a note: moves it to the trash of the vault, to the system
   * trash with `system`, or deletes it for good with `permanent`.
   * Rejects if it cannot go to the trash. Resolves with its id in the
   * trash of the vault, or `null` if it went elsewhere.
   */
  async remove(
    path: NotePath,
    options?: DeleteOptions,
  ): Promise<string | null> {
    return deleteEntry(this.context, path, "file", options);
  }
}
