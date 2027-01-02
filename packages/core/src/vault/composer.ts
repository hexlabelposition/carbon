import { findFrontmatter } from "../parser/frontmatter";
import type { LinkRewriter, LinkUpdate } from "../links/rename";
import type { NotePath } from "../types";
import { contentHash } from "../util/hash";
import type { DeleteOptions } from "./entries";
import { WriteConflictError, type Notes } from "./notes";
import { mergeProperties, readYaml } from "./template-insert";

/** What the composer needs of the vault. */
export interface ComposerHost {
  notes: Pick<Notes, "read" | "create" | "remove">;
  links: LinkRewriter;
  /** `Notes.write` for a change the vault makes: editors read it again. */
  write(path: NotePath, text: string, baseHash: string): Promise<unknown>;
}

/** What merging a note into another did. */
export interface NoteMerge {
  /** Where the text of the merged note starts in the other. */
  at: number;
  /** The links that pointed to the merged note. */
  links: LinkUpdate;
  /** The merged note in the trash of the vault; `null` if it went elsewhere. */
  trashId: string | null;
}

/**
 * Takes notes apart and puts them together: a part of one moved to
 * another, and a whole note merged into another.
 */
export class Composer {
  constructor(private readonly host: ComposerHost) {}

  /**
   * Puts `text`, a part of the note at `source`, in the note at `target`:
   * a new one (`create`, rejects if it is taken), which has nothing else,
   * or at the end of one that is there. Markdown links in it keep finding
   * their notes. Resolves with the link to write in its place; the note at
   * `source` is the caller's to change, after this, so nothing is lost if
   * it rejects.
   */
  async extract(
    source: NotePath,
    text: string,
    target: NotePath,
    { create }: { create: boolean },
  ): Promise<string> {
    const { notes, links, write } = this.host;
    const moved = trimBlock(await links.carry(source, target, text));
    if (create) {
      // Lines between two "---" at its start would become properties.
      const start = findFrontmatter(moved) === null ? "" : "\n";
      await notes.create(target, `${start}${moved}\n`);
    } else {
      const before = await notes.read(target);
      const { text: after } = appendBlock(before, moved);
      await write(target, after, contentHash(before));
    }
    return links.linkTo(target);
  }

  /**
   * Merges the note at `from` into the one at `into`: its text goes to the
   * end, its properties into those of the other (`mergeNotes`), the links
   * to it point to the other, and it goes to the trash, last, so a failure
   * before loses nothing. Rejects if either changed meanwhile.
   */
  async merge(
    from: NotePath,
    into: NotePath,
    options?: DeleteOptions,
  ): Promise<NoteMerge> {
    const { notes, links, write } = this.host;
    if (from === into) throw new Error("A note cannot be merged into itself");
    const merge = await links.prepareMerge(from, into);
    const { text, at } = mergeNotes(merge.into.text, merge.from.text);
    await write(into, text, merge.into.hash);
    const update = await merge.apply();
    if (contentHash(await notes.read(from)) !== merge.from.hash) {
      throw new WriteConflictError(from);
    }
    return { at, links: update, trashId: await notes.remove(from, options) };
  }
}

/**
 * The note `into` with the note `added` at its end, and where that starts.
 * Properties it lacks are added to its own, a list gets the items it lacks,
 * any other keeps its value, as by a template inserted. Properties that do
 * not parse stay in the text as they are written.
 */
export function mergeNotes(
  into: string,
  added: string,
): { text: string; at: number } {
  if (into.trim() === "") return { text: added, at: 0 };
  const found = findFrontmatter(added);
  const properties = found === null ? null : readYaml(found.yaml);
  const merged = properties === null ? null : mergeProperties(into, properties);
  return found === null || merged === null
    ? appendBlock(into, added)
    : appendBlock(merged, added.slice(found.block.length));
}

/** `text` at the end of `note`, a blank line between, and where it starts. */
function appendBlock(note: string, text: string): { text: string; at: number } {
  const eol = note.includes("\r\n") ? "\r\n" : "\n";
  const block = trimBlock(text).replace(/\r?\n/g, eol);
  const before = note.trimEnd();
  if (block === "") return { text: note, at: before.length };
  const start = before === "" ? "" : before + eol + eol;
  return { text: start + block + eol, at: start.length };
}

/**
 * `text` without the blank lines around it and the indent all its lines
 * share, as of an item taken out of a nested list.
 */
function trimBlock(text: string): string {
  const lines = text
    .replace(/^(?:[^\S\n]*\n)+/, "")
    .trimEnd()
    .split("\n");
  let indent: string | null = null;
  for (const line of lines) {
    if (line.trim() === "") continue;
    const own = /^[ \t]*/.exec(line)![0];
    if (indent === null) indent = own;
    while (!own.startsWith(indent)) indent = indent.slice(0, -1);
  }
  const length = indent?.length ?? 0;
  return lines.map((line) => line.slice(length)).join("\n");
}
