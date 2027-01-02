import { createIcon } from "./create-icon";

/*
 * Editing text: the clipboard, undo, selecting, renaming and deleting.
 * Each is drawn on 16 by 16 in the frame of `Icon`.
 */

/** An arrow going back round to the left. */
export const UndoIcon = createIcon(
  "UndoIcon",
  <path d="M5 3 2.5 5.5 5 8M2.5 5.5h7a4 4 0 0 1 0 8H6" />,
);

export const RedoIcon = createIcon(
  "RedoIcon",
  <path d="M11 3l2.5 2.5L11 8M13.5 5.5h-7a4 4 0 0 0 0 8H10" />,
);

/** Scissors. */
export const CutIcon = createIcon(
  "CutIcon",
  <>
    <circle cx="4.25" cy="11.75" r="2" />
    <circle cx="11.75" cy="11.75" r="2" />
    <path d="M5.6 10.3 12 1.75M10.4 10.3 4 1.75" />
  </>,
);

/** Two pages, one over the other. */
export const CopyIcon = createIcon(
  "CopyIcon",
  <>
    <rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.5" />
    <path d="M3.5 10.5h-.5A1 1 0 0 1 2 9.5V3a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5" />
  </>,
);

/** A clipboard. */
export const PasteIcon = createIcon(
  "PasteIcon",
  <>
    <path d="M5.5 2.75H4a1 1 0 0 0-1 1v9.75a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V3.75a1 1 0 0 0-1-1h-1.5" />
    <rect x="5.5" y="1.5" width="5" height="2.5" rx="0.75" />
  </>,
);

/** A smiling face. */
export const EmojiIcon = createIcon(
  "EmojiIcon",
  <>
    <circle cx="8" cy="8" r="6" />
    <path d="M5.5 9.5a3 3 0 0 0 5 0" />
    <path d="M6 6.25v.5M10 6.25v.5" />
  </>,
);

/** A frame of dashes round the text. */
export const SelectAllIcon = createIcon(
  "SelectAllIcon",
  <>
    <path d="M2 4.5V3a1 1 0 0 1 1-1h1.5M11.5 2H13a1 1 0 0 1 1 1v1.5M14 11.5V13a1 1 0 0 1-1 1h-1.5M4.5 14H3a1 1 0 0 1-1-1v-1.5M7 2h2M7 14h2M2 7v2M14 7v2" />
    <path d="M5.5 6h5M5.5 8h5M5.5 10h3" />
  </>,
);

/** A pencil. */
export const RenameIcon = createIcon(
  "RenameIcon",
  <path d="M10.75 2.25a1.77 1.77 0 0 1 2.5 2.5L5 13l-3.25.75L2.5 10.5zM9.5 3.5 12 6" />,
);

export const TrashIcon = createIcon(
  "TrashIcon",
  <>
    <path d="M2.5 4h11M6.5 4V2.5h3V4M4 4l.75 9.5a1 1 0 0 0 1 .9h4.5a1 1 0 0 0 1-.9L12 4" />
    <path d="M6.75 7v4.5M9.25 7v4.5" />
  </>,
);

/** "A" with a tick under it: a word spelled right. */
export const SpellingIcon = createIcon(
  "SpellingIcon",
  <path d="M2 10 5.25 2.5 8.5 10M3.1 7.5h4.3M8 12.25l2 2 4-4.5" />,
);

/** A book with a plus: a word added to the dictionary. */
export const AddWordIcon = createIcon(
  "AddWordIcon",
  <>
    <path d="M13 9V2H4.5A1.5 1.5 0 0 0 3 3.5v9A1.5 1.5 0 0 0 4.5 14H8M3 12.5A1.5 1.5 0 0 1 4.5 11H8" />
    <path d="M12 11v4M10 13h4" />
  </>,
);

/** Lines of text with an arrow out of them: a part moved elsewhere. */
export const ExtractIcon = createIcon(
  "ExtractIcon",
  <path d="M2.25 3.5h11.5M2.25 12.5h11.5M2.25 8h3M8 8h5.75M11.5 5.75 13.75 8l-2.25 2.25" />,
);

/** Two lines that run into one, with an arrow at its end. */
export const MergeIcon = createIcon(
  "MergeIcon",
  <path d="M2.25 3.5h2.25L8 8h5.75M2.25 12.5h2.25L8 8M11.5 5.75 13.75 8l-2.25 2.25" />,
);
