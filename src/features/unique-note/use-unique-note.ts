import { VaultError, type Vault } from "@carbon/core";
import { useCallback, useMemo } from "react";
import { useCommands } from "../commands/commands";
import { useT } from "../i18n/i18n";
import { useWorkspace } from "../workspace/workspace";
import { log } from "../log/log";
import { uniqueNoteName } from "./unique-note-name";
import { uniqueNoteEnabledPreference } from "./unique-note-options";

/** The command that makes a unique note, offered in the toolbar. */
export const NEW_UNIQUE_NOTE = "uniqueNote.new";

/** How many notes of one minute are told apart before giving up. */
const TRIES = 100;

/**
 * Offers "New unique note": a note named by the date and the minute it is
 * made (`uniqueNoteName`), where new notes go (a setting of the vault),
 * opened in the active tab, as notes are made for a Zettelkasten. Not
 * offered while the module of unique notes is off.
 */
export function useUniqueNote(vault: Vault): void {
  const t = useT();
  const { open, path: current } = useWorkspace();
  const enabled = uniqueNoteEnabledPreference.use();

  const create = useCallback(async () => {
    const now = new Date();
    const folder = await vault.notes.newNoteFolder(current);
    for (let n = 0; n < TRIES; n++) {
      const name = uniqueNoteName(now, n);
      const path = folder === "" ? name : `${folder}/${name}`;
      let at: number | undefined;
      try {
        at = await vault.notes.create(path);
      } catch (reason) {
        // Made in this minute already: the next number.
        if (reason instanceof VaultError && reason.code === "alreadyExists") {
          continue;
        }
        throw reason;
      }
      open(path, { at });
      return;
    }
  }, [vault, open, current]);

  useCommands(
    useMemo(
      () =>
        enabled
          ? [
              {
                id: NEW_UNIQUE_NOTE,
                title: t("uniqueNote.new"),
                run: () => {
                  create().catch((reason: unknown) =>
                    log.error("Could not make a unique note", reason),
                  );
                },
              },
            ]
          : [],
      [t, create, enabled],
    ),
  );
}
