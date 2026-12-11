/**
 * The Loro document behind every kind of Takes document: a flat, movable list of
 * blocks with stable ids and styled text, plus the whole edit history, snapshots and
 * writing sessions. Scripts (loroStore.ts) and notes (noteStore.ts) differ only in
 * their block types and a few metadata fields. See docs/dev/file-format.md.
 *
 * Layout (root containers):
 *   meta       LoroMap   formatVersion, id, kind ("note"; absent for scripts), and
 *                        each kind's own fields
 *   elements   LoroMovableList of LoroMap { id, type, text: LoroText (bold/italic/
 *              underline marks), and the kind's optional plain fields }
 *   snapshots  LoroMap    id → { name, draft, version, createdAt, author, branch,
 *                        merged, combined } (plain values)
 *   (others)   LoroMovableList of LoroMap of plain fields with an id, per kind: a
 *              script's storylines and ideas (writeRecords)
 *
 * A branch is a fork of the document: the same history up to where it
 * started, then its own. Nothing about the branch itself is kept in the document,
 * since bringing a branch in imports its history. Snapshots say which branch they
 * were made on.
 */
import type { LoroMovableList, OpId } from 'loro-crdt';
import { LoroDoc, LoroMap, LoroText, VersionVector, type Change, type Delta } from 'loro-crdt';
import { newId, normalizeRuns, plainText, type TextRun } from '../screenplay/model';
import type {
  CombinedPoint,
  HistoryStore,
  MergeRecord,
  SessionPoint,
  Snapshot,
  SnapshotOptions,
  Version,
} from './store';

export const FORMAT_VERSION = 1;

/** A pause longer than this starts a new writing session. */
export const SESSION_GAP_SECONDS = 30 * 60;

const STYLES = ['bold', 'italic', 'underline'] as const;

// Commits with a message stay separate changes in Loro's history, so these mark
// exact versions: the document as first created, or as imported.
const IMPORT_PREFIX = 'import:';
const CREATE_MESSAGE = 'create';
/** Snapshot bookkeeping, which changes nothing in the document. */
const SNAPSHOT_MESSAGE = 'snapshot';

type Frontiers = ReturnType<LoroDoc['frontiers']>;

export function encodeVersion(frontiers: Frontiers): Version {
  return frontiers
    .map((f) => `${f.peer}:${f.counter}`)
    .sort()
    .join(',');
}

export function decodeVersion(version: Version): Frontiers {
  if (!version) return [];
  return version.split(',').map((part) => {
    const [peer, counter] = part.split(':');
    return { peer: peer as `${number}`, counter: Number(counter) };
  });
}

/** Two changes from one commit: Loro splits large commits, and the parts share its message. */
/** A new snapshot's draft number: none, the next here, or the one asked for (never lower). */
function draftNumber(draft: boolean | number | undefined, next: number): number | null {
  if (draft === undefined || draft === false) return null;
  return draft === true ? next : Math.max(draft, next);
}

function sameCommit(a: Change, b: Change): boolean {
  return (
    a.message !== undefined &&
    a.message === b.message &&
    a.peer === b.peer &&
    b.counter === a.counter + a.length
  );
}

function configure(doc: LoroDoc): void {
  doc.configTextStyle({
    bold: { expand: 'after' },
    italic: { expand: 'after' },
    underline: { expand: 'after' },
  });
  doc.setRecordTimestamp(true);
  // Consecutive edits within a minute become one change; sessions are found from these.
  doc.setChangeMergeInterval(60);
}

function runsFromDelta(delta: Delta<string>[]): TextRun[] {
  const runs: TextRun[] = [];
  for (const op of delta) {
    if (op.insert === undefined) continue;
    const run: TextRun = { text: op.insert };
    const attrs = op.attributes ?? {};
    for (const style of STYLES) if (attrs[style]) run[style] = true;
    runs.push(run);
  }
  return normalizeRuns(runs);
}

function sameRuns(a: readonly TextRun[], b: readonly TextRun[]): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (run, i) =>
      run.text === b[i]!.text &&
      !!run.bold === !!b[i]!.bold &&
      !!run.italic === !!b[i]!.italic &&
      !!run.underline === !!b[i]!.underline,
  );
}

function hasStyles(runs: readonly TextRun[]): boolean {
  return runs.some((r) => r.bold || r.italic || r.underline);
}

function writeMarks(text: LoroText, runs: readonly TextRun[]): void {
  const length = text.length;
  if (length > 0) for (const style of STYLES) text.unmark({ start: 0, end: length }, style);
  let at = 0;
  for (const run of runs) {
    const end = at + run.text.length;
    for (const style of STYLES) if (run[style]) text.mark({ start: at, end }, style, true);
    at = end;
  }
}

/** What a block stores: its type, its text, and optional plain fields. */
export interface StoredBlock {
  type: string;
  runs: TextRun[];
  /** False for blocks whose text never has styles (stored without marks). */
  styled: boolean;
  /** Plain fields beside the text; undefined means absent. */
  attrs: Record<string, unknown>;
}

/** What was stored for a block, for building it back. */
export interface StoredFields {
  id: string;
  type: string;
  runs(): TextRun[];
  plain(): string;
  get(key: string): unknown;
}

/** How one kind of document turns its blocks into stored fields and back. */
export interface BlockCodec<B extends { id: string }> {
  write(block: B): StoredBlock;
  read(fields: StoredFields): B;
}

function readFields(map: LoroMap): StoredFields {
  const text = map.get('text') as LoroText;
  return {
    id: map.get('id') as string,
    type: map.get('type') as string,
    runs: () => runsFromDelta(text.toDelta()),
    plain: () => text.toString(),
    get: (key) => map.get(key),
  };
}

interface SnapshotRecord {
  name: string;
  draft: number | null;
  version: Version;
  createdAt: number;
  author: string;
  /** Creation order, for snapshots made within the same millisecond. */
  order: number;
  /** Absent: made on main (and every snapshot from before branches). */
  branch?: string;
  merged?: MergeRecord;
  combined?: Version[];
}

/** Thrown for bytes that aren't a Takes document of the expected kind. */
export function openDoc(bytes: Uint8Array, kind: string | undefined, what: string): LoroDoc {
  let doc: LoroDoc;
  try {
    doc = LoroDoc.fromSnapshot(bytes);
  } catch {
    throw new Error(`This file is not a Takes ${what}.`);
  }
  const meta = doc.getMap('meta');
  const format = meta.get('formatVersion') as number | undefined;
  if (format === undefined || typeof meta.get('id') !== 'string') {
    throw new Error(`This file is not a Takes ${what}.`);
  }
  if ((meta.get('kind') as string | undefined) !== kind) {
    throw new Error(`This file is not a Takes ${what}.`);
  }
  if (format > FORMAT_VERSION) {
    throw new Error(`This ${what} was saved by a newer version of Takes. Please update Takes.`);
  }
  return doc;
}

/** A new document with its metadata set; the caller adds blocks and commits. */
export function newDoc(meta: Record<string, unknown>): LoroDoc {
  const doc = new LoroDoc();
  configure(doc);
  const map = doc.getMap('meta');
  map.set('formatVersion', FORMAT_VERSION);
  map.set('id', newId());
  for (const [key, value] of Object.entries(meta)) {
    if (value !== undefined) map.set(key, value as never);
  }
  return doc;
}

export abstract class LoroBlockStore<D, B extends { id: string }> implements HistoryStore<D, B> {
  readonly id: string;
  protected readonly doc: LoroDoc;
  private readonly elements: LoroMovableList;
  private readonly codec: BlockCodec<B>;
  /** Mirror of the element ids, in list order. */
  private ids: string[];
  private readonly listeners = new Set<() => void>();

  protected constructor(doc: LoroDoc, codec: BlockCodec<B>) {
    this.doc = doc;
    this.codec = codec;
    configure(doc);
    this.elements = doc.getMovableList('elements');
    this.id = doc.getMap('meta').get('id') as string;
    this.ids = [];
    for (let i = 0; i < this.elements.length; i++) {
      this.ids.push((this.elements.get(i) as LoroMap).get('id') as string);
    }
  }

  /** A store of the same kind for another Loro document (a fork of this one). */
  protected abstract wrap(doc: LoroDoc): this;

  /** Adds the first blocks and records the document's start (as created, or as imported). */
  protected begin(blocks: readonly B[], importedFrom?: string): void {
    this.insertBlocks(0, blocks);
    this.doc.commit({ message: importedFrom ? IMPORT_PREFIX + importedFrom : CREATE_MESSAGE });
  }

  // ---- Reading -------------------------------------------------------------

  /** The document as it is in `doc` (now, or checked out at an earlier version). */
  protected abstract readFrom(doc: LoroDoc): D;

  read(): D {
    return this.readFrom(this.doc);
  }

  readAt(version: Version): D {
    if (version === this.version()) return this.read();
    // Check out the old version, read it, and come back. Nothing else runs in between.
    this.doc.checkout(decodeVersion(version));
    try {
      return this.readFrom(this.doc);
    } finally {
      this.doc.checkoutToLatest();
    }
  }

  protected readBlocks(doc: LoroDoc): B[] {
    const list = doc.getMovableList('elements');
    const blocks: B[] = [];
    for (let i = 0; i < list.length; i++) {
      blocks.push(this.codec.read(readFields(list.get(i) as LoroMap)));
    }
    return blocks;
  }

  importedFrom(): string | null {
    const name = this.doc.getMap('meta').get('importedFrom');
    return typeof name === 'string' ? name : null;
  }

  // ---- Editing -------------------------------------------------------------

  replaceBlocks(from: number, to: number, blocks: readonly B[]): void {
    if (from < 0 || to < from || to > this.ids.length) {
      throw new RangeError(`replaceBlocks(${from}, ${to}) outside 0…${this.ids.length}`);
    }
    const list = this.elements;
    const wanted = new Set(blocks.map((b) => b.id));
    // 1. Remove the blocks that are gone.
    let kept = 0;
    for (let i = to - 1; i >= from; i--) {
      if (wanted.has(this.ids[i]!)) {
        kept++;
      } else {
        list.delete(i, 1);
        this.ids.splice(i, 1);
      }
    }
    let end = from + kept;
    // 2. Put the rest in order: move kept ones, insert new ones, update changed ones.
    blocks.forEach((block, k) => {
      const target = from + k;
      const current = this.indexIn(block.id, target, end);
      if (current === -1) {
        this.insertBlocks(target, [block]);
        end++;
        return;
      }
      if (current !== target) {
        list.move(current, target);
        this.ids.splice(current, 1);
        this.ids.splice(target, 0, block.id);
      }
      this.updateElement(list.get(target) as LoroMap, block);
    });
    this.commit();
  }

  /** Sets a plain metadata field (title page, settings…), as one change. */
  protected setMeta(key: string, value: unknown): void {
    this.doc.getMap('meta').set(key, value as never);
    this.commit();
  }

  /** Records kept in the root list `name`: maps of plain fields, each with an id. */
  protected readRecords<T extends { id: string }>(doc: LoroDoc, name: string): T[] {
    const list = doc.getMovableList(name);
    const records: T[] = [];
    for (let i = 0; i < list.length; i++) {
      records.push((list.get(i) as LoroMap).toJSON() as T);
    }
    return records;
  }

  /**
   * Makes the root list `name` hold `records`, in order, matching them by id: only
   * what differs is written (so two writers' changes to different records merge).
   * One change, and none at all when nothing differs.
   */
  protected writeRecords(name: string, records: readonly { id: string }[]): void {
    const list = this.doc.getMovableList(name);
    const ids: string[] = [];
    for (let i = 0; i < list.length; i++) ids.push((list.get(i) as LoroMap).get('id') as string);
    const wanted = new Set(records.map((r) => r.id));
    let changed = false;
    for (let i = ids.length - 1; i >= 0; i--) {
      if (wanted.has(ids[i]!)) continue;
      list.delete(i, 1);
      ids.splice(i, 1);
      changed = true;
    }
    records.forEach((record, k) => {
      const at = ids.indexOf(record.id);
      if (at === -1) {
        list.insertContainer(k, new LoroMap());
        ids.splice(k, 0, record.id);
        changed = true;
      } else if (at !== k) {
        list.move(at, k);
        ids.splice(at, 1);
        ids.splice(k, 0, record.id);
        changed = true;
      }
      const map = list.get(k) as LoroMap;
      const fields = record as unknown as Record<string, unknown>;
      for (const key of map.keys() as string[]) {
        if (fields[key] === undefined) {
          map.delete(key);
          changed = true;
        }
      }
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined || map.get(key) === value) continue;
        map.set(key, value as never);
        changed = true;
      }
    });
    if (changed) this.commit();
  }

  private indexIn(id: string, from: number, end: number): number {
    for (let i = from; i < end; i++) if (this.ids[i] === id) return i;
    return -1;
  }

  private insertBlocks(index: number, blocks: readonly B[]): void {
    blocks.forEach((block, k) => {
      const stored = this.codec.write(block);
      const map = this.elements.insertContainer(index + k, new LoroMap());
      map.set('id', block.id);
      map.set('type', stored.type);
      const text = map.setContainer('text', new LoroText());
      const plain = plainText(stored.runs);
      if (plain) text.insert(0, plain);
      if (stored.styled && hasStyles(stored.runs)) writeMarks(text, stored.runs);
      for (const [key, value] of Object.entries(stored.attrs)) {
        if (value !== undefined) map.set(key, value as never);
      }
      this.ids.splice(index + k, 0, block.id);
    });
  }

  private updateElement(map: LoroMap, block: B): void {
    const stored = this.codec.write(block);
    if (map.get('type') !== stored.type) map.set('type', stored.type);
    for (const [key, value] of Object.entries(stored.attrs)) {
      const current: unknown = map.get(key);
      if (value === undefined) {
        if (current !== undefined) map.delete(key);
      } else if (current !== value) {
        map.set(key, value as never);
      }
    }
    const text = map.get('text') as LoroText;
    const plain = plainText(stored.runs);
    if (text.toString() !== plain) text.update(plain);
    if (!stored.styled) return;
    const delta = text.toDelta();
    const styledNow = delta.some((op) => op.attributes && Object.keys(op.attributes).length > 0);
    if (!styledNow && !hasStyles(stored.runs)) return;
    if (!sameRuns(runsFromDelta(delta), stored.runs)) writeMarks(text, stored.runs);
  }

  // ---- History -------------------------------------------------------------

  version(): Version {
    return encodeVersion(this.doc.frontiers());
  }

  /** Snapshot records, stored as plain values keyed by snapshot id. */
  private snapshotMap(): LoroMap<Record<string, SnapshotRecord>> {
    return this.doc.getMap('snapshots') as unknown as LoroMap<Record<string, SnapshotRecord>>;
  }

  snapshots(): Snapshot[] {
    // Loro types map entries loosely; the values are the records written below.
    const records = this.snapshotMap().entries() as unknown as Array<[string, SnapshotRecord]>;
    records.sort(([, a], [, b]) => a.createdAt - b.createdAt || a.order - b.order);
    return records.map(([id, r]) => ({
      id,
      name: r.name,
      draft: r.draft ?? null,
      version: r.version,
      createdAt: r.createdAt,
      author: r.author,
      branch: r.branch ?? null,
      merged: r.merged ?? null,
      combined: r.combined ?? [],
    }));
  }

  nextDraft(): number {
    return Math.max(0, ...this.snapshots().map((s) => s.draft ?? 0)) + 1;
  }

  createSnapshot(name: string, options: SnapshotOptions = {}): Snapshot {
    return this.writeSnapshot({
      id: newId(),
      name: name.trim() || 'Untitled snapshot',
      draft: draftNumber(options.draft, this.nextDraft()),
      version: options.version ?? this.contentVersion(),
      createdAt: Date.now(),
      author: this.doc.peerIdStr,
      branch: options.branch ?? null,
      merged: options.merged ?? null,
      combined: [],
    });
  }

  combineSnapshots(
    run: readonly CombinedPoint[],
    name: string,
    branch: string | null = null,
  ): Snapshot {
    if (run.length === 0) throw new RangeError('combineSnapshots needs at least one point');
    const byId = new Map(this.snapshots().map((s) => [s.id, s]));
    const absorbed = run.map((p) => (p.snapshot ? byId.get(p.snapshot) : undefined));
    // Oldest first: on a tie in time, the later point is the newer.
    const newest = run.reduce((a, b) => (b.time >= a.time ? b : a));
    const drafts = absorbed.map((s) => s?.draft ?? 0);
    // Points combined before are combined again, so their sessions stay out of the list.
    const combined = run
      .flatMap((p, k) => [...(absorbed[k]?.combined ?? []), p.version])
      .filter((v) => v !== newest.version);
    const map = this.snapshotMap();
    for (const s of absorbed) if (s) map.delete(s.id);
    return this.writeSnapshot({
      id: newId(),
      name: name.trim() || 'Untitled snapshot',
      draft: Math.max(...drafts) || null,
      version: newest.version,
      // In the list where the newest point was.
      createdAt: newest.time,
      author: this.doc.peerIdStr,
      branch,
      merged: absorbed.find((s) => s?.merged)?.merged ?? null,
      combined: [...new Set(combined)],
    });
  }

  private writeSnapshot(snapshot: Snapshot): Snapshot {
    const map = this.snapshotMap();
    const { id, branch, merged, combined, ...fields } = snapshot;
    const orders = (map.values() as unknown as SnapshotRecord[]).map((r) => r.order);
    const record: SnapshotRecord = { ...fields, order: Math.max(-1, ...orders) + 1 };
    if (branch) record.branch = branch;
    if (merged) record.merged = merged;
    if (combined.length) record.combined = combined;
    map.set(id, record);
    this.commit(SNAPSHOT_MESSAGE);
    return snapshot;
  }

  renameSnapshot(id: string, name: string): void {
    const map = this.snapshotMap();
    const record = map.get(id) as SnapshotRecord | undefined;
    if (!record) return;
    map.set(id, { ...record, name: name.trim() || record.name });
    this.commit(SNAPSHOT_MESSAGE);
  }

  private changesInOrder(): Change[] {
    const changes: Change[] = [];
    for (const list of this.doc.getAllChanges().values()) changes.push(...list);
    return changes.sort((a, b) => a.lamport - b.lamport);
  }

  origin(): Version {
    const changes = this.changesInOrder();
    const first = changes[0];
    if (!first) return '';
    // Loro splits a large commit into several changes; they share its message.
    let end = first;
    for (const change of changes.slice(1)) {
      if (!sameCommit(end, change)) break;
      end = change;
    }
    return encodeVersion([{ peer: end.peer, counter: end.counter + end.length - 1 }]);
  }

  sessions(): SessionPoint[] {
    // In time order: after a branch is brought in, its changes and this line's
    // interleave in Loro's order, but each line's sessions are apart in time.
    const changes = this.changesInOrder().sort(
      (a, b) => a.timestamp - b.timestamp || a.lamport - b.lamport,
    );

    const sessions: Array<{ changes: Change[] }> = [];
    for (const change of changes) {
      const last = sessions.at(-1);
      const previous = last?.changes.at(-1);
      const importing = last?.changes[0]!.message?.startsWith(IMPORT_PREFIX) ?? false;
      if (
        last &&
        previous &&
        previous.peer === change.peer &&
        change.timestamp - previous.timestamp <= SESSION_GAP_SECONDS &&
        // An import is a point of its own: the document exactly as it came in.
        (!importing || sameCommit(previous, change))
      ) {
        last.changes.push(change);
      } else {
        sessions.push({ changes: [change] });
      }
    }

    // Only changes to the content count: making snapshots changes nothing in it.
    const touchesContent = (c: Change) => c.message !== SNAPSHOT_MESSAGE;
    const points = sessions
      .map(({ changes: cs }) => cs.filter(touchesContent))
      .filter((cs) => cs.length > 0);
    const merges = this.snapshots().flatMap((s) => (s.merged ? [s.merged] : []));
    return points.map((cs, k) => {
      const first = cs[0]!;
      const last = cs.at(-1)!;
      const message = first.message ?? '';
      const end = { peer: last.peer, counter: last.counter + last.length - 1 };
      const point: SessionPoint = {
        version: encodeVersion([end]),
        start: first.timestamp * 1000,
        end: last.timestamp * 1000,
        label: message.startsWith(IMPORT_PREFIX)
          ? `Imported from ${message.slice(IMPORT_PREFIX.length)}`
          : null,
        author: first.peer,
        current: k === points.length - 1 && last.peer === this.doc.peerIdStr,
      };
      // Brought in by a merge: in what came in, but not in this line before.
      const from = merges.find(
        (m) => this.within([end], m.version) && !this.within([end], m.before),
      );
      if (from) point.broughtFrom = from.branch;
      return point;
    });
  }

  /** Whether everything up to `frontiers` is part of `version`. */
  private within(frontiers: OpId[], version: Version): boolean {
    try {
      const vv = this.doc.frontiersToVV(decodeVersion(version));
      const cmp = this.doc.frontiersToVV(frontiers).compare(vv);
      return cmp !== undefined && cmp <= 0;
    } catch {
      // A version this document doesn't hold.
      return false;
    }
  }

  // ---- Files and events ----------------------------------------------------

  export(): Uint8Array {
    return this.doc.export({ mode: 'snapshot' });
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * The version of the content itself: the current one without the snapshot
   * bookkeeping made since. After a branch is brought in, a version can have
   * several heads.
   */
  contentVersion(): Version {
    let heads = this.doc.frontiers();
    for (;;) {
      const next: OpId[] = [];
      let dropped = false;
      for (const head of heads) {
        const change = this.doc.getChangeAt(head);
        if (change.message !== SNAPSHOT_MESSAGE) {
          next.push(head);
          continue;
        }
        // Step back over the snapshot change: to what it was made on.
        dropped = true;
        next.push(...change.deps);
        if (change.counter > 0) next.push({ peer: change.peer, counter: change.counter - 1 });
      }
      if (!dropped) return encodeVersion(heads);
      heads = next.length ? this.doc.vvToFrontiers(this.doc.frontiersToVV(next)) : [];
      if (!heads.length) return '';
    }
  }

  lastEdited(): number {
    let latest = 0;
    for (const list of this.doc.getAllChanges().values()) {
      for (const c of list) {
        if (c.message !== SNAPSHOT_MESSAGE) latest = Math.max(latest, c.timestamp);
      }
    }
    return latest * 1000;
  }

  // ---- Branches -------------------------------------------------------------

  fork(version?: Version): this {
    if (version === undefined) return this.wrap(this.doc.fork());
    const store = this.wrap(this.doc.forkAt(decodeVersion(version)));
    // A snapshot's record is written after its version, so the fork lacks the ones
    // of versions it holds: copy them.
    const map = store.snapshotMap();
    let copied = false;
    for (const [id, record] of this.snapshotMap().entries() as unknown as Array<
      [string, SnapshotRecord]
    >) {
      if (map.get(id) || !this.within(decodeVersion(record.version), version)) continue;
      map.set(id, record);
      copied = true;
    }
    if (copied) store.commit(SNAPSHOT_MESSAGE);
    return store;
  }

  commonVersion(other: this): Version {
    const theirs = other.doc.oplogVersion().toJSON();
    const shared = new Map<`${number}`, number>();
    for (const [peer, end] of this.doc.oplogVersion().toJSON()) {
      const otherEnd = theirs.get(peer);
      if (otherEnd !== undefined) shared.set(peer, Math.min(end, otherEnd));
    }
    return encodeVersion(this.doc.vvToFrontiers(VersionVector.parseJSON(shared)));
  }

  holdsAll(other: this): boolean {
    const cmp = other.doc.oplogVersion().compare(this.doc.oplogVersion());
    return cmp !== undefined && cmp <= 0;
  }

  holds(version: Version): boolean {
    // Holding an operation means holding everything it came after.
    const have = this.doc.oplogVersion();
    try {
      return decodeVersion(version).every(({ peer, counter }) => (have.get(peer) ?? 0) > counter);
    } catch {
      return false;
    }
  }

  bringIn(other: this, blocks: readonly B[]): void {
    this.doc.commit();
    this.doc.import(other.doc.export({ mode: 'update', from: this.doc.oplogVersion() }));
    this.reindex();
    this.replaceBlocks(0, this.ids.length, blocks);
  }

  /**
   * Rebuilds the id mirror after an import. Two lines can each have added an element
   * with the same id (restoring the same scene); only the first is kept.
   */
  private reindex(): void {
    const seen = new Set<string>();
    this.ids = [];
    for (let i = 0; i < this.elements.length; i++) {
      const id = (this.elements.get(i) as LoroMap).get('id') as string;
      if (seen.has(id)) {
        this.elements.delete(i, 1);
        i--;
        continue;
      }
      seen.add(id);
      this.ids.push(id);
    }
  }

  private commit(message?: string): void {
    this.doc.commit(message ? { message } : {});
    for (const listener of this.listeners) listener();
  }
}
