/**
 * One open document (a script or a note): its store, the file it lives in, and
 * autosave. No UI here; the app reacts to the events.
 *
 * A document is one .takes file (the Loro document with all its history). A plain-
 * text copy can be written beside it on every save and is never read back: Fountain
 * for scripts, Markdown for notes. Where the file lives (a project folder, or the
 * untitled projects folder) is the project's business (src/project/).
 */
import { fileName, type Disk } from '../files/disk';
import type { HistoryStore } from './store';

/** Save this long after the last change… */
export const AUTOSAVE_IDLE_MS = 1500;
/** …but never let changes wait longer than this while typing goes on. */
export const AUTOSAVE_MAX_MS = 10_000;

export interface SessionEvents {
  /** After every successful save, with its time (ms since the epoch). */
  onSaved?: (at: number) => void;
  onError?: (message: string) => void;
}

// Any document store: the session only exports it and listens for changes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyStore = HistoryStore<any, { id: string }>;

/** The plain-text copy for a document at `path`, or null for none. */
export type CopyWriter<S> = (path: string, store: S) => { path: string; text: string } | null;

export interface SessionOptions<S> {
  copy?: CopyWriter<S>;
  events?: SessionEvents;
}

/** "episodes/101-pilot.takes" → "episodes/101-pilot.fountain". */
export function withExtension(path: string, extension: string): string {
  return path.replace(/\.takes$/i, '') + extension;
}

export class DocumentSession<S extends AnyStore = AnyStore> {
  /** When the file was last written; null until the first save. */
  lastSaved: number | null = null;
  /** Who hears about saves and failures (see listen). */
  private events: SessionEvents;
  readonly store: S;
  private pending = false;
  private firstPending: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private writing: Promise<void> = Promise.resolve();
  private closed = false;
  private readonly unsubscribe: () => void;
  private currentPath: string;
  private readonly disk: Disk;
  private readonly copy: CopyWriter<S> | undefined;

  private constructor(store: S, path: string, disk: Disk, options: SessionOptions<S>) {
    this.store = store;
    this.currentPath = path;
    this.disk = disk;
    this.copy = options.copy;
    this.events = options.events ?? {};
    this.unsubscribe = store.onChange(() => this.changed());
  }

  /**
   * Hears about this document's saves and failures until the returned function is
   * called (the window showing the document listens while it is shown).
   */
  listen(events: SessionEvents): () => void {
    this.events = events;
    return () => {
      if (this.events === events) this.events = {};
    };
  }

  /** A new document at `path`, written straight away. */
  static async create<S extends AnyStore>(
    disk: Disk,
    path: string,
    store: S,
    options: SessionOptions<S> = {},
  ): Promise<DocumentSession<S>> {
    const session = new DocumentSession(store, path, disk, options);
    session.pending = true;
    await session.flush();
    if (session.pending) throw new Error(`Couldn't create ${fileName(path)}.`);
    return session;
  }

  /** Opens a .takes file. Throws a readable message if it can't. */
  static async open<S extends AnyStore>(
    disk: Disk,
    path: string,
    open: (bytes: Uint8Array) => S,
    options: SessionOptions<S> = {},
  ): Promise<DocumentSession<S>> {
    const bytes = await disk.readBytes(path);
    let store: S;
    try {
      store = open(bytes);
    } catch (error) {
      throw new Error(`Couldn't open ${fileName(path)}: ${(error as Error).message}`, {
        cause: error,
      });
    }
    return new DocumentSession(store, path, disk, options);
  }

  get path(): string {
    return this.currentPath;
  }

  /** Writes any unsaved changes now. Resolves when they are on disk (or failed). */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.writing = this.writing.then(() => this.writeIfPending());
    return this.writing;
  }

  /** The file moved (its project folder was saved elsewhere): keep saving there. */
  relocate(path: string): void {
    this.currentPath = path;
  }

  /** Stops autosaving, after writing what's pending. */
  async closeAndFlush(): Promise<void> {
    await this.flush();
    this.close();
  }

  /** Stops autosaving without writing (the document is being thrown away). */
  async discard(): Promise<void> {
    this.close();
    await this.writing;
  }

  private close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.unsubscribe();
  }

  private changed(): void {
    if (this.closed) return;
    this.pending = true;
    const now = Date.now();
    this.firstPending ??= now;
    clearTimeout(this.timer);
    const wait = Math.max(0, Math.min(AUTOSAVE_IDLE_MS, this.firstPending + AUTOSAVE_MAX_MS - now));
    this.timer = setTimeout(() => void this.flush(), wait);
  }

  private async writeIfPending(): Promise<void> {
    if (!this.pending) return;
    this.pending = false;
    this.firstPending = null;
    try {
      await this.disk.writeBytes(this.currentPath, this.store.export());
      const copy = this.copy?.(this.currentPath, this.store);
      if (copy) await this.disk.writeText(copy.path, copy.text);
      this.lastSaved = Date.now();
      this.events.onSaved?.(this.lastSaved);
    } catch (error) {
      this.pending = true;
      this.events.onError?.(error instanceof Error ? error.message : String(error));
    }
  }
}
