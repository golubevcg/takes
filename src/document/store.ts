/**
 * The document store: the one place a document (a script or a note) and its whole
 * history live. The UI talks to this interface only, with plain data (blocks,
 * version strings), so the Loro document behind it could later move to the Rust
 * side without UI changes.
 *
 * Every edit is kept. Snapshots are named versions; session points are the state
 * at the end of each writing session, found from the edit history itself.
 */
import type { NoteBlock, NoteDocument } from '../notes/model';
import type {
  Idea,
  ScriptBlock,
  ScriptDocument,
  ScriptSettings,
  Storyline,
  TitlePageField,
} from '../screenplay/model';

/** A version of the document: an opaque string (Loro frontiers, encoded). */
export type Version = string;

/** A branch brought into this one. */
export interface MergeRecord {
  /** The branch brought in: its id, or null for main. */
  branch: string | null;
  /** That branch's version as it came in. */
  version: Version;
  /** This branch's version just before. */
  before: Version;
}

export interface Snapshot {
  id: string;
  name: string;
  /** Draft number ("Draft 3"), or null for a plain snapshot. */
  draft: number | null;
  version: Version;
  /** Milliseconds since the epoch. */
  createdAt: number;
  /** Who made it: the editing session's id (the same screen will later show other writers). */
  author: string;
  /** The branch it was made on: its id, or null for main. */
  branch: string | null;
  /** Set on the snapshot a merge makes. */
  merged: MergeRecord | null;
  /** Versions of the points combined into this one ("Combine into one"), oldest first. */
  combined: Version[];
}

/** Where a new snapshot comes from, when it isn't the current version of main. */
export interface SnapshotOptions {
  /**
   * A draft: true for the next number here, or a number (the next across an
   * episode's branches; never below the next here).
   */
  draft?: boolean | number;
  /** An earlier version (a session point kept as a snapshot). */
  version?: Version;
  /** The branch it is made on (null or absent: main). */
  branch?: string | null;
  merged?: MergeRecord;
}

/** One point of a run being combined: a snapshot, or a session point between them. */
export interface CombinedPoint {
  /** The snapshot's id; absent for a session point. */
  snapshot?: string;
  version: Version;
  /** When it was made, ms since the epoch. */
  time: number;
}

export interface SessionPoint {
  /** The version at the end of the session (also its id). */
  version: Version;
  /** Milliseconds since the epoch. */
  start: number;
  end: number;
  /** "Imported from Pilot.fountain" for an import, else null. */
  label: string | null;
  author: string;
  /** Still going on: the latest session, by this run of the app. */
  current: boolean;
  /** Made on another branch and brought in by a merge: that branch (null for main). */
  broughtFrom?: string | null;
}

/** What every document (script or note) offers: its content, edits by block, and history. */
export interface HistoryStore<D, B extends { id: string }> {
  /** Stable id of this document (survives renames and moves). */
  readonly id: string;

  /** The document now. */
  read(): D;
  /** The document at an earlier version. */
  readAt(version: Version): D;
  /** The file this document was imported from ("Pilot.fountain"), if any. */
  importedFrom(): string | null;

  /**
   * Replaces blocks [from, to) of the current block list with `blocks`, matching
   * them by id: unchanged blocks cost nothing, moved ones keep their identity and
   * history, edited text is stored as an edit, not a rewrite.
   */
  replaceBlocks(from: number, to: number, blocks: readonly B[]): void;

  /** The current version. */
  version(): Version;
  /** The current version of the content, leaving out snapshot bookkeeping made since. */
  contentVersion(): Version;
  /** The document as it began: as imported, or as first created. */
  origin(): Version;
  /** When the content last changed, ms since the epoch. */
  lastEdited(): number;
  snapshots(): Snapshot[];
  /** Names the current version, or `version` (to keep a session point as a snapshot). */
  createSnapshot(name: string, options?: SnapshotOptions): Snapshot;
  renameSnapshot(id: string, name: string): void;
  /**
   * Makes a run of points (oldest first) one snapshot, at the newest of them: only the
   * labels and the list change, the edits stay. It keeps the highest draft number among them.
   */
  combineSnapshots(run: readonly CombinedPoint[], name: string, branch?: string | null): Snapshot;
  /** The next free draft number. */
  nextDraft(): number;
  /** Writing sessions, oldest first (the current one included). */
  sessions(): SessionPoint[];

  // ---- Branches ---------------------------------------------------------------------

  /**
   * A new line of this document's history: from now, or from an earlier version. It
   * holds everything up to there, snapshots included, and goes on separately.
   */
  fork(version?: Version): this;
  /** The latest version both lines hold: where they parted, or were last brought together. */
  commonVersion(other: this): Version;
  /** Whether everything `other` holds is here already (nothing to bring in). */
  holdsAll(other: this): boolean;
  /** Whether this line holds `version` (of this document, made on any line of it). */
  holds(version: Version): boolean;
  /**
   * Brings `other`'s history into this line, then makes the content `blocks` (the
   * merge as the writer decided it), as one change on top.
   */
  bringIn(other: this, blocks: readonly B[]): void;

  /** Everything, history included: the bytes of a .takes file. */
  export(): Uint8Array;
  /** Called after every change (for autosave). Returns an unsubscribe function. */
  onChange(listener: () => void): () => void;
}

/** A script. */
export interface DocumentStore extends HistoryStore<ScriptDocument, ScriptBlock> {
  settings(): ScriptSettings;
  setTitlePage(fields: readonly TitlePageField[]): void;
  setSettings(settings: ScriptSettings): void;
  /** The timeline's rows, in order (A, B, C…). */
  storylines(): Storyline[];
  /** Makes the storylines these, in this order; only what differs is written. */
  setStorylines(storylines: readonly Storyline[]): void;
  /** The timeline's loose ideas, in order. */
  ideas(): Idea[];
  setIdeas(ideas: readonly Idea[]): void;
}

/** A note: series bible, characters, locations, research. */
export type NoteStore = HistoryStore<NoteDocument, NoteBlock>;
