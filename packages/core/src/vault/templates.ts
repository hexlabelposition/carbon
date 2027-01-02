import type { TextChange } from "../parser/frontmatter-edit";
import type { NotePath } from "../types";
import { VaultError } from "../errors";
import { CONFIG_FILE, readVaultConfig, writeVaultConfig } from "./config";
import { formatDate } from "./date-format";
import type { VaultContext } from "./entries";
import type { Notes } from "./notes";
import { normalizePath } from "./path";

/**
 * The settings of the templates, a setting of the vault: the folder they
 * are kept in, from the root ("" for the root itself), and the formats
 * `{{date}}` and `{{time}}` are written by (`formatDate`); and the
 * template every new note starts from, a path of the vault ("" for none).
 */
export interface TemplateSettings {
  folder: string;
  dateFormat: string;
  timeFormat: string;
  newNote: string;
}

export const DEFAULT_TEMPLATE_SETTINGS: TemplateSettings = {
  folder: "",
  dateFormat: "YYYY-MM-DD",
  timeFormat: "HH:mm",
  newNote: "",
};

/** The key of the settings in `.carbon/config.json`. */
const CONFIG_KEY = "templates";

/**
 * The templates of a vault: notes that others start from, kept in a
 * folder of their own, a setting of the vault (ARCHITECTURE.md, 4.1).
 */
export class Templates {
  /** Whether new notes start from their template: `setForNewNotes`. */
  private forNewNotes: () => boolean = () => true;

  constructor(
    private readonly context: Pick<VaultContext, "root" | "fs" | "own">,
    private readonly notes: Pick<Notes, "read" | "create">,
  ) {}

  /**
   * The settings of the templates, as `.carbon/config.json` says: read
   * each time, so a change made by hand or on another device counts at
   * once.
   */
  async settings(): Promise<TemplateSettings> {
    const config = await readVaultConfig(this.context.root, this.context.fs);
    return parseTemplateSettings(config[CONFIG_KEY]);
  }

  /** Sets the settings of the templates, in `.carbon/config.json`. */
  async setSettings(settings: TemplateSettings): Promise<void> {
    const { root, fs, own } = this.context;
    await writeVaultConfig(root, fs, CONFIG_KEY, settings);
    await own.wrote(`${root}/${CONFIG_FILE}`);
  }

  /** The folder of the templates, from the root ("" for the root). */
  async folder(): Promise<string> {
    return (await this.settings()).folder;
  }

  /** Sets the folder of the templates, the other settings kept. */
  async setFolder(folder: string): Promise<void> {
    await this.setSettings({ ...(await this.settings()), folder });
  }

  /**
   * The text of the template `template` (a path of the vault, ".md" may
   * be left out) for the note at `note` made or filled in at `date`, its
   * fields filled in (`fillTemplate`). Rejects if it cannot be read.
   */
  async render(template: string, note: NotePath, date: Date): Promise<string> {
    const name = template.trim();
    const file = /\.md$/i.test(name) ? name : `${name}.md`;
    const text = await this.notes.read(normalizePath(file) ?? file);
    return fillTemplate(text, note, date, await this.settings());
  }

  /**
   * Sets when new notes start from their template (`newNoteText`), asked
   * as each is made: not while the module of templates is off. Always
   * until set.
   */
  setForNewNotes(when: () => boolean): void {
    this.forNewNotes = when;
  }

  /**
   * The text a new note at `path` made at `date` starts with by the
   * template of new notes, its `{{cursor}}` still in it (`takeCursor`).
   * `undefined` without one, or if it cannot be read: the note is then
   * made as without it. Nor for a note made in the folder of templates, a
   * new template: its fields would be filled in.
   */
  async newNoteText(path: NotePath, date: Date): Promise<string | undefined> {
    if (!this.forNewNotes()) return undefined;
    const { newNote, folder } = await this.settings();
    if (newNote.trim() === "") return undefined;
    if (folder !== "" && path.startsWith(`${folder}/`)) return undefined;
    try {
      return await this.render(newNote, path, date);
    } catch {
      return undefined;
    }
  }

  /**
   * Makes a note from the template `template` in `folder`, named `name`
   * or, taken, `name 1`, `name 2`...: its fields filled in for it, its
   * `{{cursor}}` taken out. Gives its path and where the cursor goes
   * (`null` without `{{cursor}}`). Rejects if the template cannot be read
   * or the note made.
   */
  async createNote(
    template: string,
    folder: string,
    name: string,
    date: Date,
  ): Promise<{ path: NotePath; cursor: number | null }> {
    const dir = normalizePath(folder) ?? "";
    for (let n = 0; ; n++) {
      const file = `${n === 0 ? name : `${name} ${n}`}.md`;
      const path = dir === "" ? file : `${dir}/${file}`;
      const { text, cursor } = takeCursor(
        await this.render(template, path, date),
      );
      try {
        await this.notes.create(path, text);
      } catch (error) {
        // Taken: the next number.
        if (error instanceof VaultError && error.code === "alreadyExists") {
          continue;
        }
        throw error;
      }
      return { path, cursor };
    }
  }
}

/** The fields of templates, `{{cursor}}` among them. */
const FIELD = /\{\{(date|time|title|cursor)\}\}/g;

/** Where the cursor goes once the template is in: taken out then. */
const CURSOR = "{{cursor}}";

/** What a field gives for the note at `path` at `date`. */
function fieldValue(
  field: string,
  path: NotePath,
  date: Date,
  settings: Pick<TemplateSettings, "dateFormat" | "timeFormat">,
): string {
  if (field === "date") return formatDate(settings.dateFormat, date);
  if (field === "time") return formatDate(settings.timeFormat, date);
  if (field === "title") {
    return (path.split("/").pop() ?? path).replace(/\.md$/i, "");
  }
  return "";
}

/**
 * The fields of a template filled in for the note at `path` made at
 * `date`: `{{title}}` its name, `{{date}}` and `{{time}}` written by the
 * formats of `settings`. `{{cursor}}` stays, for `takeCursor`.
 */
export function fillTemplate(
  text: string,
  path: NotePath,
  date: Date,
  settings: Pick<TemplateSettings, "dateFormat" | "timeFormat">,
): string {
  return text.replace(FIELD, (whole, field: string) =>
    field === "cursor" ? whole : fieldValue(field, path, date, settings),
  );
}

/**
 * `text` without its `{{cursor}}`, and where the first one was (`null`
 * without one): where the cursor goes.
 */
export function takeCursor(text: string): {
  text: string;
  cursor: number | null;
} {
  const at = text.indexOf(CURSOR);
  return {
    text: text.replaceAll(CURSOR, ""),
    cursor: at === -1 ? null : at,
  };
}

/**
 * The changes that fill in the fields of a note itself, as
 * `fillTemplate` and `takeCursor` do for a template: in the offsets of
 * `text`, in order, and where the first `{{cursor}}` was in the text
 * after them (`null` without one).
 */
export function fillFields(
  text: string,
  path: NotePath,
  date: Date,
  settings: Pick<TemplateSettings, "dateFormat" | "timeFormat">,
): { changes: TextChange[]; cursor: number | null } {
  const changes: TextChange[] = [];
  let cursor: number | null = null;
  let shift = 0;
  for (const match of text.matchAll(FIELD)) {
    const from = match.index;
    const to = from + match[0].length;
    const insert = fieldValue(match[1], path, date, settings);
    if (match[1] === "cursor") cursor ??= from + shift;
    changes.push({ from, to, insert });
    shift += insert.length - (to - from);
  }
  return { changes, cursor };
}

/** The settings as stored, each one missing or wrong as by default. */
function parseTemplateSettings(value: unknown): TemplateSettings {
  const stored =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  // A format left empty writes nothing: the default one instead.
  const format = (key: "dateFormat" | "timeFormat") => {
    const got = stored[key];
    return typeof got === "string" && got.trim() !== ""
      ? got
      : DEFAULT_TEMPLATE_SETTINGS[key];
  };
  const folder = stored.folder;
  return {
    folder: typeof folder === "string" ? (normalizePath(folder) ?? "") : "",
    dateFormat: format("dateFormat"),
    timeFormat: format("timeFormat"),
    newNote: typeof stored.newNote === "string" ? stored.newNote : "",
  };
}
