import { useContext, useMemo, type ReactNode } from "react";
import { Tooltip } from "../../../ui/Tooltip";
import { TruncatedText } from "../../../ui/TruncatedText";
import { ResetIcon } from "../../../ui/icons";
import { SettingsSearchContext, useSettingFound } from "../settings-search";

/**
 * Settings that go together, as a card: one row each, thin lines between
 * them, and a title above when given. With none of its settings found by
 * the search (`data-setting`) the card is not shown.
 */
export function Rows({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  const search = useContext(SettingsSearchContext);
  const inside = useMemo(
    () =>
      title === undefined
        ? search
        : { ...search, under: [...search.under, title] },
    [search, title],
  );
  return (
    <section className="flex flex-col gap-2 not-has-[[data-setting]]:hidden">
      {title !== undefined && (
        <h3 className="px-1 text-small font-medium text-muted">{title}</h3>
      )}
      <div className="flex flex-col divide-y divide-line rounded-lg border border-line">
        <SettingsSearchContext value={inside}>{children}</SettingsSearchContext>
      </div>
    </section>
  );
}

/** A setting: its name and its control. Left out if the search is for others. */
export function Row({
  label,
  hint,
  children,
}: {
  label: string;
  /** A line under the label, as an example of what the setting gives. */
  hint?: string;
  children: ReactNode;
}) {
  const found = useSettingFound(label, hint ?? "");
  if (!found) return null;
  return (
    <div
      data-setting
      className="flex min-h-12 items-center justify-between gap-4 px-4 py-2"
    >
      {/* A long label is cut short, the whole of it on hover; the control
          keeps its width. */}
      {hint === undefined ? (
        <TruncatedText text={label} side="top" />
      ) : (
        <span className="flex min-w-0 flex-col">
          <TruncatedText text={label} side="top" />
          <span className="truncate text-small text-faint">{hint}</span>
        </span>
      )}
      <div className="flex shrink-0 items-center">{children}</div>
    </div>
  );
}

/**
 * A part of a card that is no row with a name, as a list of words: found
 * by `text`, what it shows.
 */
export function RowBlock({
  text,
  children,
}: {
  text: string;
  children: ReactNode;
}) {
  const found = useSettingFound(text);
  if (!found) return null;
  return <div data-setting>{children}</div>;
}

/**
 * Puts a setting back to its default: an arrow turning back, framed as
 * the control of the setting beside it. Faded while the setting is the
 * default, so the row keeps its layout.
 */
export function ResetButton({
  label,
  disabled,
  onReset,
}: {
  label: string;
  disabled: boolean;
  onReset: () => void;
}) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        // Framed as the list button beside it.
        className="flex size-7 shrink-0 items-center justify-center rounded-md border border-line-strong bg-panel text-muted outline-none hover:bg-raise hover:text-fg focus-visible:ring-1 focus-visible:ring-line-strong disabled:opacity-50 disabled:hover:bg-panel disabled:hover:text-muted"
        onClick={onReset}
      >
        <ResetIcon className="size-5" />
      </button>
    </Tooltip>
  );
}
