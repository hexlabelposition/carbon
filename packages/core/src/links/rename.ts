import type { IndexStore } from "../index/index-store";
import { linkTargets, parseNote } from "../parser/parse-note";
import type { EntryKind } from "../platform";
import type { Link, NotePath, TextRange } from "../types";
import { contentHash } from "../util/hash";
import { linkKeys, NoteFinder } from "./resolve";

/** What a rename did to the links of the vault. */
export interface LinkUpdate {
  /** Notes whose links were rewritten, by their path after the rename. */
  updated: NotePath[];
  /**
   * Notes whose links needed rewriting but were not written: they changed
   * since they were read, or could not be read or written.
   */
  failed: NotePath[];
}

/** What the rewriter needs from the vault. */
export interface RewriteHost {
  /** The index, caught up with every change so far. */
  index(): Promise<IndexStore>;
  read(path: NotePath): Promise<string>;
  /** `Notes.write`: rejects if the note is no longer `baseHash`. */
  write(path: NotePath, text: string, baseHash: string): Promise<unknown>;
}

/** A rename prepared before the files move; `apply` once they have. */
export interface Rewrite {
  apply(): Promise<LinkUpdate>;
}

/** A merge of two notes prepared: their texts, and the other links. */
export interface MergeRewrite {
  /** The note that goes: its text, its links as they are in the other. */
  from: PreparedText;
  /** The note that stays, its links to the one that goes now to itself. */
  into: PreparedText;
  /** Writes the links in the other notes. */
  apply(): Promise<LinkUpdate>;
}

interface PreparedText {
  text: string;
  /** The `contentHash` of the note as it is on disk. */
  hash: string;
}

interface Edit extends TextRange {
  text: string;
}

const NOTHING: Rewrite = { apply: async () => ({ updated: [], failed: [] }) };

/**
 * Keeps links pointing at notes that are renamed or moved
 * (ARCHITECTURE.md, section 4.4). The links are found before the move,
 * while the index still knows the old paths, and written after it:
 *
 * - links in any note that resolve to a moved note get its new path;
 * - Markdown links in a moved note get addresses relative to its new
 *   folder.
 *
 * A wiki link keeps its form: a name stays a name while that name finds
 * the note, else it becomes the path from the vault root. Headings,
 * aliases, `.md` and the spelling of Markdown addresses are kept. A link
 * that resolves through an alias needs no change and gets none. A link
 * to another note that a moved note takes over by name is not changed.
 */
export class LinkRewriter {
  constructor(private readonly host: RewriteHost) {}

  /**
   * Finds what moving the note or folder `from` to `to` breaks. Without
   * an index there is nothing to go by, and nothing is rewritten.
   */
  async prepare(from: string, to: string, kind: EntryKind): Promise<Rewrite> {
    const store = await this.host.index().catch(() => null);
    if (store === null) return NOTHING;

    const moveOf = (path: NotePath): NotePath | null => {
      if (kind === "file") return path === from ? to : null;
      return path.startsWith(`${from}/`) ? to + path.slice(from.length) : null;
    };
    const newPath = (path: NotePath) => moveOf(path) ?? path;

    const paths = [...(await store.stamps()).keys()];
    const moved = paths.filter((path) => moveOf(path) !== null);
    if (moved.length === 0) return NOTHING;
    const sources = new Set([...moved, ...(await store.linkSources(moved))]);

    const vault = {
      newPath,
      before: new NoteFinder(paths),
      after: new NoteFinder(paths.map(newPath)),
    };
    const plans: Plan[] = [];
    const failed: NotePath[] = [];
    for (const source of sources) {
      const text = await this.host.read(source).catch(() => null);
      if (text === null) {
        failed.push(newPath(source));
        continue;
      }
      const edits = editsFor(source, text, vault);
      if (edits.length > 0) plans.push({ path: source, text, edits });
    }

    return { apply: () => this.write(plans, failed, newPath) };
  }

  /**
   * Finds what goes with the note at `from` merged into the one at `into`:
   * links in any note that resolve to `from` get the path of `into`, and
   * Markdown links in its text get addresses relative to the folder of
   * `into`. Rejects if either note cannot be read.
   */
  async prepareMerge(from: NotePath, into: NotePath): Promise<MergeRewrite> {
    const store = await this.host.index();
    const paths = new Set([...(await store.stamps()).keys(), from, into]);
    const newPath = (path: NotePath) => (path === from ? into : path);
    const vault: MovedVault = {
      newPath,
      before: new NoteFinder(paths),
      after: new NoteFinder([...paths].filter((path) => path !== from)),
    };
    const prepare = async (path: NotePath): Promise<PreparedText> => {
      const text = await this.host.read(path);
      return {
        text: applyEdits(text, editsFor(path, text, vault)),
        hash: contentHash(text),
      };
    };
    const own = { from: await prepare(from), into: await prepare(into) };

    const plans: Plan[] = [];
    const failed: NotePath[] = [];
    for (const source of await store.linkSources([from])) {
      if (source === from || source === into) continue;
      const text = await this.host.read(source).catch(() => null);
      if (text === null) {
        failed.push(source);
        continue;
      }
      const edits = editsFor(source, text, vault);
      if (edits.length > 0) plans.push({ path: source, text, edits });
    }
    return { ...own, apply: () => this.write(plans, failed, newPath) };
  }

  /**
   * `text`, a part of the note at `source`, as it is written in the note
   * at `target`: its Markdown links relative to that folder.
   */
  async carry(
    source: NotePath,
    target: NotePath,
    text: string,
  ): Promise<string> {
    const finder = new NoteFinder(await this.paths());
    const vault = {
      newPath: (path: NotePath) => path,
      before: finder,
      after: finder,
    };
    return applyEdits(text, editsFor(source, text, vault, target));
  }

  /** A wiki link to the note at `target`: by its name if that finds it. */
  async linkTo(target: NotePath): Promise<string> {
    const finder = new NoteFinder(new Set([...(await this.paths()), target]));
    return `[[${wikiTarget("", target, target, finder)}]]`;
  }

  /** The notes of the vault, as the index knows them. */
  private async paths(): Promise<NotePath[]> {
    return [...(await (await this.host.index()).stamps()).keys()];
  }

  /** Writes the links of `plans`, each note where it is by now. */
  private async write(
    plans: readonly Plan[],
    failed: readonly NotePath[],
    newPath: (path: NotePath) => NotePath,
  ): Promise<LinkUpdate> {
    const update: LinkUpdate = { updated: [], failed: [...failed] };
    for (const { path, text, edits } of plans) {
      const target = newPath(path);
      try {
        await this.host.write(
          target,
          applyEdits(text, edits),
          contentHash(text),
        );
        update.updated.push(target);
      } catch {
        update.failed.push(target);
      }
    }
    return update;
  }
}

/** The edits one note needs, found in `text`. */
interface Plan {
  path: NotePath;
  text: string;
  edits: Edit[];
}

interface MovedVault {
  newPath(path: NotePath): NotePath;
  /** Finds notes in the vault as it is before the move. */
  before: NoteFinder;
  /** And after it. */
  after: NoteFinder;
}

/**
 * The changes the text of the note at `source` needs, written in the note
 * at `newSource` from now on.
 */
function editsFor(
  source: NotePath,
  text: string,
  vault: MovedVault,
  newSource: NotePath = vault.newPath(source),
): Edit[] {
  const ranges = linkTargets(text);
  const edits = new Map<number, Edit>();
  for (const link of parseNote(source, text).links) {
    const range = ranges.get(link.start);
    // Not found by path or name: through an alias, or not at all.
    const target = vault.before.find(linkKeys(source, link));
    if (range === undefined || target === null) continue;
    const newTarget = vault.newPath(target);
    const relative = link.kind === "markdown" && newSource !== source;
    if (newTarget === target && !relative) continue;

    const written = text.slice(range.start, range.end);
    const replacement = rewriteTarget(
      link,
      written,
      newSource,
      newTarget,
      vault,
    );
    // A definition shared by links by reference is changed once.
    if (replacement !== written) {
      edits.set(range.start, { ...range, text: replacement });
    }
  }
  return [...edits.values()];
}

function rewriteTarget(
  link: Link,
  written: string,
  source: NotePath,
  target: NotePath,
  vault: MovedVault,
): string {
  return link.kind === "wiki"
    ? wikiTarget(written, source, target, vault.after)
    : markdownAddress(written, source, target);
}

/** The note part of a wiki link in `source` that finds `target`. */
function wikiTarget(
  written: string,
  source: NotePath,
  target: NotePath,
  after: NoteFinder,
): string {
  const [, lead, core, trail] = /^(\s*)(.*?)(\s*)$/s.exec(written) ?? [];
  const root = core.startsWith("/") ? "/" : "";
  const bare = core.replace(/^\/+/, "");
  const base = target.replace(/\.md$/i, "");
  // "[[Note.md]]" stays with its extension.
  const extension = /\.md$/i.test(bare) ? target.slice(base.length) : "";

  if (!bare.includes("/")) {
    const name = base.slice(base.lastIndexOf("/") + 1) + extension;
    const found = after.find(linkKeys(source, { kind: "wiki", target: name }));
    if (found === target) return lead + name + trail;
  }
  return lead + root + base + extension + trail;
}

/** The address of a Markdown link in `source` that finds `target`. */
function markdownAddress(
  written: string,
  source: NotePath,
  target: NotePath,
): string {
  const angle = /^<.*>$/s.test(written);
  const inner = angle ? written.slice(1, -1) : written;
  const hash = inner.indexOf("#");
  const fragment = hash === -1 ? "" : inner.slice(hash);
  const old = decode(hash === -1 ? inner : inner.slice(0, hash)).trim();

  const path = old.startsWith("/")
    ? `/${target}`
    : relativePath(
        source.slice(0, Math.max(0, source.lastIndexOf("/"))),
        target,
      );
  if (path === old) return written;
  return angle ? `<${path}${fragment}>` : encodeAddress(path) + fragment;
}

/** The path from the folder `from` to `to`, both from the vault root. */
function relativePath(from: string, to: NotePath): string {
  const up = from === "" ? [] : from.split("/");
  const down = to.split("/");
  let shared = 0;
  while (
    shared < up.length &&
    shared < down.length - 1 &&
    up[shared] === down[shared]
  ) {
    shared++;
  }
  return [
    ...Array<string>(up.length - shared).fill(".."),
    ...down.slice(shared),
  ].join("/");
}

/** Escapes what would end or break an address written without `<>`. */
function encodeAddress(path: string): string {
  // `encodeURIComponent` leaves parentheses as they are.
  return path.replace(/[%\s()<>]/g, (c) =>
    c === "(" ? "%28" : c === ")" ? "%29" : encodeURIComponent(c),
  );
}

function decode(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
}

/** The text with every edit made; the edits do not overlap. */
function applyEdits(text: string, edits: readonly Edit[]): string {
  let result = text;
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  }
  return result;
}
