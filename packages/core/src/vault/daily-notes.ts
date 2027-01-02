import type { NotePath } from "../types";
import { VaultError } from "../errors";
import { CONFIG_FILE, readVaultConfig, writeVaultConfig } from "./config";
import { formatDay } from "./date-format";
import type { VaultContext } from "./entries";
import type { Notes } from "./notes";
import { normalizePath, resolveNewInVault } from "./path";
import { takeCursor, type Templates } from "./templates";

/**
 * How the daily notes of a vault are kept, a setting of the vault: in
 * `folder` (from the root, "" or "/" for the root itself), named by the
 * day as `format` writes it (`formatDay`), and starting with the text of
 * the note `template` when one is given.
 */
export interface DailyNoteSettings {
  folder: string;
  format: string;
  template: string;
}

export const DEFAULT_DAILY_NOTE_SETTINGS: DailyNoteSettings = {
  folder: "",
  format: "YYYY-MM-DD",
  template: "",
};

/** The key of the settings in `.carbon/config.json`. */
const CONFIG_KEY = "dailyNotes";

/** What a daily note opened is, and whether it was made just now. */
export interface DailyNote {
  path: NotePath;
  created: boolean;
  /** Where the cursor goes in a note just made: its template's `{{cursor}}`. */
  cursor?: number;
}

/**
 * The daily notes: one note a day, named by its date, made the first time
 * that day's note is opened (ARCHITECTURE.md, section 4.1).
 */
export class DailyNotes {
  constructor(
    private readonly context: Pick<VaultContext, "root" | "fs" | "own">,
    private readonly notes: Notes,
    private readonly templates: Templates,
  ) {}

  /**
   * How daily notes are kept, as `.carbon/config.json` says: read each
   * time, so a change made by hand or on another device counts at once.
   */
  async settings(): Promise<DailyNoteSettings> {
    const config = await readVaultConfig(this.context.root, this.context.fs);
    return parseDailyNoteSettings(config[CONFIG_KEY]);
  }

  /** Sets how daily notes are kept, in `.carbon/config.json`. */
  async setSettings(settings: DailyNoteSettings): Promise<void> {
    const { root, fs, own } = this.context;
    await writeVaultConfig(root, fs, CONFIG_KEY, settings);
    await own.wrote(`${root}/${CONFIG_FILE}`);
  }

  /** The path of the daily note of the day `day`. */
  async pathFor(day: Date): Promise<NotePath> {
    return dailyNotePath(await this.settings(), day);
  }

  /** The days of `days` that have a daily note already. */
  async existing(days: readonly Date[]): Promise<Date[]> {
    const settings = await this.settings();
    const { root, fs } = this.context;
    const found = await Promise.all(
      days.map((day) =>
        fs.exists(resolveNewInVault(root, dailyNotePath(settings, day))),
      ),
    );
    return days.filter((_, i) => found[i]);
  }

  /**
   * The daily note of the day `day`, made if it is not there yet: with
   * the text of the template, its fields filled in (`Templates.render`), or
   * as any new note starts without one, from the template of new notes
   * too, its `{{date}}` the day. A template that cannot be read is left
   * out, as the template at all with `template: false` (the module of
   * templates turned off). Its `{{cursor}}` is taken out, the place given
   * as `cursor`. Rejects if the note cannot be made.
   */
  async open(
    day: Date,
    { template = true }: { template?: boolean } = {},
  ): Promise<DailyNote> {
    const settings = await this.settings();
    const path = dailyNotePath(settings, day);
    const { root, fs } = this.context;
    if (await fs.exists(resolveNewInVault(root, path))) {
      return { path, created: false };
    }
    const filled = template
      ? await this.templateText(settings, path, day)
      : undefined;
    const { text, cursor } =
      filled === undefined
        ? { text: undefined, cursor: null }
        : takeCursor(filled);
    try {
      await this.notes.create(path, text);
    } catch (error) {
      // Made in the meantime, by a sync tool or another window.
      if (error instanceof VaultError && error.code === "alreadyExists") {
        return { path, created: false };
      }
      throw error;
    }
    return cursor === null
      ? { path, created: true }
      : { path, created: true, cursor };
  }

  private async templateText(
    settings: DailyNoteSettings,
    path: NotePath,
    day: Date,
  ): Promise<string | undefined> {
    if (settings.template.trim() !== "") {
      try {
        return await this.templates.render(settings.template, path, day);
      } catch {
        // As any new note starts, below.
      }
    }
    return this.templates.newNoteText(path, day);
  }
}

/**
 * The path of the daily note of `day` by `settings`. A format that gives
 * nothing, or climbs out of the vault, falls back to the default one.
 */
export function dailyNotePath(
  settings: DailyNoteSettings,
  day: Date,
): NotePath {
  const folder = normalizePath(settings.folder) ?? "";
  const name =
    normalizePath(formatDay(settings.format, day)) ??
    formatDay(DEFAULT_DAILY_NOTE_SETTINGS.format, day);
  return `${folder === "" ? "" : `${folder}/`}${name}.md`;
}

/** The settings as stored, each one missing or wrong as by default. */
function parseDailyNoteSettings(value: unknown): DailyNoteSettings {
  const stored =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  const text = (key: keyof DailyNoteSettings) =>
    typeof stored[key] === "string"
      ? stored[key]
      : DEFAULT_DAILY_NOTE_SETTINGS[key];
  const format = text("format");
  return {
    folder: text("folder"),
    format: format.trim() === "" ? DEFAULT_DAILY_NOTE_SETTINGS.format : format,
    template: text("template"),
  };
}
