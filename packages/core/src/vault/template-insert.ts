import { parseDocument } from "yaml";
import { findFrontmatter, readFrontmatter } from "../parser/frontmatter";
import { editFrontmatter, type TextChange } from "../parser/frontmatter-edit";
import { takeCursor } from "./templates";

/** What inserting a template into a note does to it. */
export interface TemplateInsert {
  /**
   * The changes to the note, in its offsets before them, in order and
   * apart, as CodeMirror takes them.
   */
  changes: TextChange[];
  /** Where the cursor goes, in the offsets of the note after them. */
  cursor: number;
}

/**
 * Inserts the template `template` (its fields filled in) into the note
 * `note` in place of `from` to `to`, as Obsidian does: the text of the
 * template goes there, its frontmatter into the note's own. A property
 * the note has not is added; one it has keeps its value, a list getting
 * the items of the template it lacks, as `tags`. A note without
 * frontmatter gets the template's. A selection in the frontmatter of the
 * note moves to just after it, as text has no place there. The cursor
 * goes where the template has `{{cursor}}` (`takeCursor`), else after it.
 *
 * A note as yet untouched, empty or with only `start`, the text a new note
 * starts with (as its name as a heading), is replaced by the template
 * whole: it starts from the template instead, its heading not twice.
 *
 * A frontmatter that does not parse, the note's or the template's, is
 * not merged: the template goes in as it is written, nothing of it lost.
 */
export function insertTemplate(
  note: string,
  from: number,
  to: number,
  template: string,
  start = "",
): TemplateInsert {
  if (note.trim() === "" || note.trim() === start.trim()) {
    const { text, cursor } = takeCursor(template);
    return {
      changes: [{ from: 0, to: note.length, insert: text }],
      cursor: cursor ?? text.length,
    };
  }
  const plain = (at: number, end: number): TemplateInsert => {
    const { text, cursor } = takeCursor(template);
    return {
      changes: [{ from: at, to: end, insert: text }],
      cursor: at + (cursor ?? text.length),
    };
  };

  const found = findFrontmatter(template);
  if (found === null) return plain(from, to);
  const properties = readYaml(found.yaml);
  if (properties === null) return plain(from, to);
  const { text: body, cursor: mark } = takeCursor(
    template.slice(found.block.length),
  );

  const own = findFrontmatter(note);
  const ownLength = own?.block.length ?? 0;
  // Not inside the frontmatter of the note.
  const at = Math.max(from, ownLength);
  const end = Math.max(to, ownLength);

  const merged = mergeProperties(note, properties);
  if (merged === null) return plain(at, end);
  const block = findFrontmatter(merged)?.block ?? "";
  const changes: TextChange[] = [];
  if (block !== (own?.block ?? "")) {
    changes.push({ from: 0, to: ownLength, insert: block });
  }
  if (body !== "" || at !== end)
    changes.push({ from: at, to: end, insert: body });
  return {
    changes,
    cursor: at + (block.length - ownLength) + (mark ?? body.length),
  };
}

/**
 * The note with `properties` merged into its frontmatter, as
 * `insertTemplate` says; `null` if its frontmatter does not parse.
 */
export function mergeProperties(
  note: string,
  properties: Record<string, unknown>,
): string | null {
  const read = readFrontmatter(note);
  if (read === null && findFrontmatter(note) !== null) return null;
  const values = new Map(read?.entries.map((e) => [e.key, e.value]) ?? []);
  let text = note;
  for (const [key, value] of Object.entries(properties)) {
    const has = values.has(key);
    const old = values.get(key);
    let next: unknown;
    if (!has) next = value;
    else if (Array.isArray(old) && Array.isArray(value)) {
      const added = value.filter(
        (item) => !old.some((was) => sameItem(key, was, item)),
      );
      if (added.length === 0) continue;
      next = [...old, ...added];
    } else continue;
    const change = editFrontmatter(text, { kind: "set", key, value: next });
    if (change === null) return null;
    text = text.slice(0, change.from) + change.insert + text.slice(change.to);
  }
  return text;
}

/** Whether two items of a list are one: tags differ in case only. */
function sameItem(key: string, a: unknown, b: unknown): boolean {
  if (key === "tags" && typeof a === "string" && typeof b === "string") {
    return (
      a.replace(/^#/, "").toLowerCase() === b.replace(/^#/, "").toLowerCase()
    );
  }
  return a === b;
}

/** A YAML mapping; `null` for YAML that does not parse or is no mapping. */
export function readYaml(yaml: string): Record<string, unknown> | null {
  if (yaml.trim() === "") return {};
  const doc = parseDocument(yaml, { uniqueKeys: false });
  if (doc.errors.length > 0) return null;
  const data: unknown = doc.toJS();
  return typeof data === "object" && data !== null && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : null;
}
