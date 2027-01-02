// Public API of @carbon/core. The UI imports only from here.

export { AppSettings } from "./config/app-settings";
export type { RecentVault } from "./config/app-settings";

export { Vault } from "./vault/vault";
export { VaultError } from "./errors";
export type { VaultErrorCode } from "./errors";
export { checkVaultName, DRAFTS_FOLDER, TRASH_FOLDER } from "./vault/path";
export type { DiscardOptions, TrashItem, VaultTrash } from "./vault/trash";
export type { Bookmarks } from "./vault/bookmarks";
export type {
  EntryInfo,
  FileTimes,
  IndexStatus,
  VaultEvents,
  VaultOptions,
} from "./vault/vault";
export type { VaultChange } from "./vault/watch";
export type { DeleteOptions } from "./vault/entries";
export type { Folders } from "./vault/folders";
export { WriteConflictError } from "./vault/notes";
export {
  attachmentFolder,
  attachmentLink,
  ATTACHMENTS_FOLDER,
  DEFAULT_ATTACHMENT_LOCATION,
  linkedFile,
} from "./vault/attachments";
export type { AttachmentLocation, Attachments } from "./vault/attachments";
export {
  DEFAULT_NEW_NOTE_LOCATION,
  newNoteFolder,
  placeNewNote,
} from "./vault/new-notes";
export type { NewNoteLocation } from "./vault/new-notes";
export {
  dailyNotePath,
  DEFAULT_DAILY_NOTE_SETTINGS,
} from "./vault/daily-notes";
export { formatDate, formatDay } from "./vault/date-format";
export type {
  DailyNote,
  DailyNotes,
  DailyNoteSettings,
} from "./vault/daily-notes";
export {
  DEFAULT_TEMPLATE_SETTINGS,
  fillFields,
  takeCursor,
} from "./vault/templates";
export { insertTemplate } from "./vault/template-insert";
export type { TemplateInsert } from "./vault/template-insert";
export type { Templates, TemplateSettings } from "./vault/templates";
export type { Composer, NoteMerge } from "./vault/composer";
export { Autosave } from "./vault/autosave";
export type { AutosaveOptions, SaveState } from "./vault/autosave";
export type { Notes } from "./vault/notes";
export type { FileNode, FolderNode, TreeNode } from "./vault/tree";
export { contentHash } from "./util/hash";
export { lineChanges } from "./util/line-diff";
export type { LineChanges } from "./util/line-diff";
export {
  DEFAULT_HISTORY_OPTIONS,
  type HistoryOptions,
  type NoteHistory,
  type NoteVersion,
  type VersionSource,
} from "./history/note-history";
export { historyFileName } from "./vault/vault";

export { parseFiles } from "./parser/parse-files";
export { markdownParser, parseNote } from "./parser/parse-note";
export { wikiLink } from "./parser/wiki-link";
export { hashtag, isTagLabel } from "./parser/hashtag";
export { blockId, isBlockId } from "./parser/block-id";
export { math } from "./parser/math";
export { noteMarkdown } from "./parser/note-markdown";
export { noteComment } from "./parser/note-comment";
export { highlightMark, highlightTag } from "./parser/highlight-mark";
export { footnote, footnoteText, noteFootnotes } from "./parser/footnote";
export type { FootnoteDefinition, NoteFootnotes } from "./parser/footnote";
export {
  asFragment,
  fragmentRange,
  newBlockId,
  noteBlocks,
  withBlockId,
} from "./parser/blocks";
export type { FragmentRange, NoteBlock } from "./parser/blocks";
export { readFrontmatter } from "./parser/frontmatter";
export {
  applyChanges,
  DEFAULT_FORMAT_RULES,
  formatNote,
} from "./parser/format-note";
export type { FormatRules } from "./parser/format-note";
export type { FrontmatterEntry } from "./parser/frontmatter";
export { editFrontmatter, propertyValue } from "./parser/frontmatter-edit";
export type { PropertyEdit, TextChange } from "./parser/frontmatter-edit";

export { IndexStore, SCHEMA_VERSION, indexFileName } from "./index/index-store";
export type { FollowedLink, Links } from "./links/links";
export { LOCAL_GRAPH_DEPTH } from "./links/graph";
export type { GlobalGraphOptions, Graph, GraphOptions } from "./links/graph";
export { linksToFile } from "./links/resolve";
export type { LinkUpdate } from "./links/rename";
export type { IndexEntry, NoteStamp } from "./index/index-store";
export type { ScanWaits } from "./index/scan";
export type { SearchSort } from "./search/filter";
export type {
  QueryOptions,
  Search,
  SearchOptions,
  TitleOptions,
} from "./search/search";
export type { TitleHit } from "./search/titles";
export { tagTree } from "./tags/tags";
export type { TagNode, TagRename, Tags } from "./tags/tags";
export type { Properties, PropertyRename } from "./properties/properties";

export type {
  Entry,
  EntryKind,
  FileSystem,
  FsEvent,
  FsEventKind,
  NoteFile,
  NoteParser,
  ParsedFile,
  Platform,
  RemoveOptions,
  SettingsStore,
  SqlDatabase,
  SqlDatabases,
  SqlPlace,
  SqlStatement,
  SqlValue,
  NoteStat,
  Stat,
  Trash,
  Watcher,
} from "./platform";

export type {
  Backlink,
  GraphEdge,
  GraphNode,
  Heading,
  Link,
  Mention,
  NoteAlias,
  NoteGraph,
  NoteMetadata,
  NotePath,
  OutgoingLink,
  ParsedNote,
  SearchHit,
  TagCount,
  PropertyCount,
  PropertyNote,
  TextRange,
  UnresolvedTarget,
} from "./types";
