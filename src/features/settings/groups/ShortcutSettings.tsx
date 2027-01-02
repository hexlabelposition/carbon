import { useEffect, useState } from "react";
import { isMac, keys } from "../../commands/commands";
import { Shortcut } from "../../../ui/Shortcut";
import { useT } from "../../i18n/i18n";
import { bindingOf, canBind } from "../../shortcuts/keymap";
import {
  SHORTCUTS,
  isDefault,
  isReserved,
  resetAllBindings,
  setBinding,
  setRecordingShortcut,
  useAnyChanged,
  useConflicts,
  useBinding,
  type ShortcutId,
  type ShortcutSection,
} from "../../shortcuts/shortcuts";
import { templatesEnabledPreference } from "../../templates/template-options";
import { homeEnabledPreference } from "../../home/home-options";
import { useSearchingSettings } from "../settings-search";
import { Row, Rows, ResetButton } from "./SettingsRows";

/**
 * The shortcuts the user can change: a click on the keys of one, then the
 * keys to give it. Keys another shortcut has too are marked red on both;
 * keys the app keeps for itself, or without Ctrl, Cmd or Alt, are not
 * taken. Listed in parts: the app, the editor, and the templates while
 * their module is on; the keys of the start page only while its is.
 */
export function ShortcutSettings() {
  const t = useT();
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const changed = useAnyChanged();
  const conflicts = useConflicts();
  // Among the results of a search only the shortcuts found are shown, with
  // what is said of their keys.
  const searching = useSearchingSettings();
  const templates = templatesEnabledPreference.use();
  // The keys of the start page not while its module is off.
  const home = homeEnabledPreference.use();
  const sections: readonly ShortcutSection[] = templates
    ? ["app", "editor", "templates"]
    : ["app", "editor"];

  // While keys are recorded no shortcut runs, not even Escape of the dialog.
  useEffect(() => {
    if (recording === null) return;
    setRecordingShortcut(true);
    function onKeyDown(event: KeyboardEvent) {
      if (recording === null) return;
      event.preventDefault();
      event.stopPropagation();
      const plain =
        !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
      if (plain && event.key === "Escape") {
        setRecording(null);
        return;
      }
      if (plain && (event.key === "Backspace" || event.key === "Delete")) {
        setBinding(recording, null);
        setNotice(null);
        setRecording(null);
        return;
      }
      const binding = bindingOf(event, isMac);
      // A modifier alone: the rest of the keys are still to come.
      if (binding === null) return;
      if (!canBind(binding)) {
        setNotice(t("settings.shortcuts.needModifier"));
        return;
      }
      if (isReserved(binding)) {
        setNotice(t("settings.shortcuts.reserved", { keys: keys(binding) }));
        return;
      }
      setBinding(recording, binding);
      setNotice(null);
      setRecording(null);
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      setRecordingShortcut(false);
    };
  }, [recording, t]);

  return (
    <div className="flex flex-col gap-3">
      {!searching && (
        <p className="text-muted">{t("settings.shortcuts.hint")}</p>
      )}
      {sections.map((section) => (
        <Rows key={section} title={t(`settings.shortcuts.${section}`)}>
          {SHORTCUTS.filter(
            (shortcut) =>
              ("section" in shortcut ? shortcut.section : "app") === section &&
              (home || shortcut.id !== "shell.home"),
          ).map((shortcut) => (
            <ShortcutRow
              key={shortcut.id}
              id={shortcut.id}
              label={t(
                shortcut.label,
                "params" in shortcut ? shortcut.params : undefined,
              )}
              recording={recording === shortcut.id}
              conflict={conflicts.has(shortcut.id)}
              onRecord={(on) => {
                setNotice(null);
                setRecording(on ? shortcut.id : null);
              }}
            />
          ))}
        </Rows>
      ))}
      <div className="flex min-h-7 items-center justify-between gap-4">
        <p
          role="status"
          className={`text-small ${
            notice === null && conflicts.size > 0 ? "text-danger" : "text-muted"
          }`}
        >
          {notice ??
            (conflicts.size > 0 ? t("settings.shortcuts.conflict") : null)}
        </p>
        {!searching && (
          <button
            type="button"
            disabled={!changed}
            className="h-7 shrink-0 rounded-md border border-line-strong bg-panel px-2.5 outline-none hover:bg-raise focus-visible:ring-1 focus-visible:ring-line-strong disabled:text-faint disabled:hover:bg-panel"
            onClick={() => {
              resetAllBindings();
              setNotice(null);
            }}
          >
            {t("settings.shortcuts.resetAll")}
          </button>
        )}
      </div>
    </div>
  );
}

/** One shortcut: its keys, to click and record anew, and a reset. */
function ShortcutRow({
  id,
  label,
  recording,
  conflict,
  onRecord,
}: {
  id: ShortcutId;
  label: string;
  recording: boolean;
  /** Another shortcut has the same keys. */
  conflict: boolean;
  onRecord: (on: boolean) => void;
}) {
  const t = useT();
  const binding = useBinding(id);
  const fallback = SHORTCUTS.find((s) => s.id === id)?.fallback ?? "";
  return (
    <Row label={label}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`${label}: ${
            binding === null ? t("settings.shortcuts.none") : keys(binding)
          }`}
          aria-pressed={recording}
          aria-invalid={conflict && !recording}
          // No frame of its own: the keys in their boxes are the button,
          // at the right edge; only a soft ground shows it on a hover.
          className="flex h-7 items-center justify-end rounded-md px-1.5 outline-none hover:bg-raise focus-visible:ring-1 focus-visible:ring-line-strong aria-pressed:bg-raise"
          onClick={() => onRecord(!recording)}
          onBlur={() => {
            if (recording) onRecord(false);
          }}
        >
          {recording ? (
            <span className="text-muted">{t("settings.shortcuts.record")}</span>
          ) : binding === null ? (
            <span className="text-faint">{t("settings.shortcuts.none")}</span>
          ) : (
            <Shortcut text={keys(binding)} danger={conflict} />
          )}
        </button>
        <ResetButton
          label={t("settings.resetTo", { value: keys(fallback) })}
          disabled={isDefault(id, binding)}
          onReset={() => setBinding(id, fallback)}
        />
      </div>
    </Row>
  );
}

/**
 * Settings that go together, as a card: one row each, thin lines between
 * them, and a title above when given.
 */
