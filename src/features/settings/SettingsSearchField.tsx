import type { Ref } from "react";
import { useT } from "../i18n/i18n";

/**
 * The search above the groups of settings. Escape empties it first and
 * only then closes the dialog; the arrows go on to the groups while it is
 * empty (`onLeave`).
 */
export function SettingsSearchField({
  query,
  onQuery,
  onLeave,
  ref,
}: {
  query: string;
  onQuery: (query: string) => void;
  onLeave: () => void;
  ref?: Ref<HTMLInputElement>;
}) {
  const t = useT();
  return (
    <input
      ref={ref}
      type="text"
      aria-label={t("settings.search")}
      value={query}
      placeholder={t("settings.search")}
      spellCheck={false}
      autoComplete="off"
      className="mb-2 h-8 w-full shrink-0 rounded-md border border-line-strong bg-bg px-2.5 outline-none placeholder:text-faint focus:border-faint"
      onChange={(event) => onQuery(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && query !== "") {
          onQuery("");
          event.stopPropagation();
        }
        if (
          (event.key === "ArrowDown" || event.key === "ArrowUp") &&
          query === ""
        ) {
          event.preventDefault();
          onLeave();
        }
      }}
    />
  );
}
