/**
 * The file system as the document and project layers see it. In the desktop app
 * this is the Rust side (src-tauri/src/files.rs: atomic writes, project folders,
 * the untitled folder, recent projects; only folders the writer chose are
 * reachable). In a plain browser (development, end-to-end tests) it is a small disk
 * kept in localStorage, so autosave and reopening can be exercised there too.
 */
import { invoke } from '@tauri-apps/api/core';

export interface RecentProject {
  /** The project folder. */
  path: string;
  title: string;
  kind: 'script' | 'series';
  /** Milliseconds since the epoch. */
  openedAt: number;
}

export interface RecentList {
  /** The project open when the app last closed (it may be untitled), to reopen at launch. */
  last: string | null;
  /** Named projects, most recently opened first. */
  projects: RecentProject[];
}

export interface Disk {
  readBytes(path: string): Promise<Uint8Array>;
  /** Atomic: a crash leaves the old file or the new one, never half of each. */
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  readText(path: string): Promise<string>;
  writeText(path: string, text: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  /** Creates a folder and any missing parents. */
  createDir(path: string): Promise<void>;
  /** Moves a folder to `to`, which must not exist yet. */
  moveDir(from: string, to: string): Promise<void>;
  /** Copies a folder to `to`, which must not exist yet. */
  copyDir(from: string, to: string): Promise<void>;
  /** The folder for projects that haven't been saved under a name yet. */
  untitledDir(): Promise<string>;
  /** Deletes a project folder inside the untitled folder; refuses anything else. */
  removeUntitled(path: string): Promise<void>;
  recentProjects(): Promise<RecentList>;
  /**
   * Marks `path` as the project open now. With `entry` (a named project) it also
   * goes to the top of the recent list.
   */
  rememberProject(path: string, entry: Omit<RecentProject, 'path'> | null): Promise<void>;
  /** Takes a project off the recent list (it moved, or the writer removed it). */
  forgetProject(path: string): Promise<void>;
}

export const nativeDisk: Disk = {
  async readBytes(path) {
    return new Uint8Array(await invoke<ArrayBuffer>('read_file_bytes', { path }));
  },
  async writeBytes(path, bytes) {
    // Sent as the raw request body; header values must be ASCII, paths need not be.
    await invoke('write_file_bytes', bytes, { headers: { path: encodeURIComponent(path) } });
  },
  readText: (path) => invoke<string>('read_text_file', { path }),
  writeText: (path, contents) => invoke('write_text_file', { path, contents }),
  exists: (path) => invoke<boolean>('path_exists', { path }),
  createDir: (path) => invoke('create_dir', { path }),
  moveDir: (from, to) => invoke('move_dir', { from, to }),
  copyDir: (from, to) => invoke('copy_dir', { from, to }),
  untitledDir: () => invoke<string>('untitled_dir'),
  removeUntitled: (path) => invoke('remove_untitled', { path }),
  // The Rust side sends the list as tuples: [last, [[openedAt, kind, title, path]…]].
  async recentProjects() {
    const [last, projects] =
      await invoke<[string | null, Array<[number, string, string, string]>]>('recent_projects');
    return {
      last,
      projects: projects.map(([openedAt, kind, title, path]) => ({
        path,
        title,
        kind: kind === 'series' ? 'series' : 'script',
        openedAt,
      })),
    };
  },
  rememberProject: (path, entry) =>
    invoke('remember_project', {
      path,
      entry: entry ? [entry.title, entry.kind, Math.round(entry.openedAt)] : null,
    }),
  forgetProject: (path) => invoke('forget_project', { path }),
};

type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const PREFIX = 'takes.disk:';
const UNTITLED = '/untitled';
const RECENT = 'takes.recent';
const MAX_RECENT = 20;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** A disk in a key-value store (localStorage in the browser, a Map in tests). */
export function storageDisk(storage: KeyValue): Disk {
  const read = (path: string) => {
    const value = storage.getItem(PREFIX + path);
    if (value === null) throw new Error(`Couldn't open ${fileName(path)}: the file doesn't exist.`);
    return value;
  };
  /** Every stored path under the folder `dir`. */
  const under = (dir: string) => {
    const paths: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(`${PREFIX}${dir}/`)) paths.push(key.slice(PREFIX.length));
    }
    return paths;
  };
  const has = (path: string) => storage.getItem(PREFIX + path) !== null || under(path).length > 0;
  const copy = (from: string, to: string, move: boolean) => {
    if (has(to)) throw new Error(`Couldn't save to ${fileName(to)}: it already exists.`);
    for (const path of under(from)) {
      const target = to + path.slice(from.length);
      storage.setItem(PREFIX + target, storage.getItem(PREFIX + path)!);
      if (move) storage.removeItem(PREFIX + path);
    }
  };
  const recent = (): RecentList => {
    try {
      const value = JSON.parse(storage.getItem(RECENT) ?? '') as RecentList;
      return { last: value.last ?? null, projects: value.projects ?? [] };
    } catch {
      return { last: null, projects: [] };
    }
  };
  const later = <T>(fn: () => T) => Promise.resolve().then(fn);
  return {
    readBytes: (path) => later(() => fromBase64(read(path))),
    writeBytes: (path, bytes) => later(() => storage.setItem(PREFIX + path, toBase64(bytes))),
    readText: (path) => later(() => read(path)),
    writeText: (path, text) => later(() => storage.setItem(PREFIX + path, text)),
    exists: (path) => later(() => has(path)),
    createDir: () => later(() => undefined),
    moveDir: (from, to) => later(() => copy(from, to, true)),
    copyDir: (from, to) => later(() => copy(from, to, false)),
    untitledDir: () => later(() => UNTITLED),
    removeUntitled: (path) =>
      later(() => {
        if (!path.startsWith(`${UNTITLED}/`)) throw new Error(`Refused to remove ${path}.`);
        for (const p of under(path)) storage.removeItem(PREFIX + p);
        storage.removeItem(PREFIX + path);
      }),
    recentProjects: () => later(recent),
    rememberProject: (path, entry) =>
      later(() => {
        const list = recent();
        list.last = path;
        if (entry) {
          list.projects = [{ path, ...entry }, ...list.projects.filter((p) => p.path !== path)];
          list.projects.length = Math.min(list.projects.length, MAX_RECENT);
        }
        storage.setItem(RECENT, JSON.stringify(list));
      }),
    forgetProject: (path) =>
      later(() => {
        const list = recent();
        list.projects = list.projects.filter((p) => p.path !== path);
        if (list.last === path) list.last = null;
        storage.setItem(RECENT, JSON.stringify(list));
      }),
  };
}

/** A key-value store in memory, for tests. */
export function memoryStorage(): KeyValue & { keys(): string[] } {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
    key: (index) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
    keys: () =>
      [...map.keys()].filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length)),
  };
}

export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** "Pilot.takes" → "Pilot". */
export function baseName(name: string): string {
  return name.replace(/\.(takes|fountain|spmd|txt)$/i, '');
}

/** Joins a folder and a relative path ("episodes/101-pilot.takes") with the folder's separator. */
export function joinPath(dir: string, name: string): string {
  const separator = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  const rest = name.split(/[\\/]/).join(separator);
  return dir.endsWith(separator) ? dir + rest : dir + separator + rest;
}

export function dirName(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return cut < 0 ? '' : path.slice(0, cut);
}
