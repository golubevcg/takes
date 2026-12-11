/**
 * The project manifest (takes.json): the tree of seasons, episodes and
 * notes, in order. Pure data and pure functions: every change returns a new
 * manifest, and the project session (project.ts) writes it to disk.
 *
 * Nodes have stable random ids, so a later merge of two writers' trees can match
 * them; documents keep the file name they were created with.
 */
import { newId } from '../screenplay/model';

export const MANIFEST_FILE = 'takes.json';
export const MANIFEST_FORMAT = 1;

export type NodeKind = 'season' | 'folder' | 'episode' | 'note';
/** What a note is about, for its icon and its place in the tree. */
export type NoteRole = 'bible' | 'characters' | 'locations' | 'research' | 'other';

export interface ProjectNode {
  id: string;
  kind: NodeKind;
  title: string;
  /** Episodes in a series: "101". */
  number?: string;
  /** Episodes and notes: the document, relative to the project folder, with "/". */
  file?: string;
  /** Notes. */
  role?: NoteRole;
  /** Seasons and folders. */
  children?: ProjectNode[];
  /** Episodes: branches of the script besides main. */
  branches?: BranchEntry[];
  /** Episodes: deleted branches, in the bin with the files they had. */
  deletedBranches?: DeletedBranch[];
}

/**
 * A branch of an episode's script: a fork of its history in a file of its own,
 * "episodes/101-pilot.branches/alt-ending.takes". Main is the episode's own file.
 */
export interface BranchEntry {
  id: string;
  name: string;
  /** Relative to the project folder, with "/". */
  file: string;
  /** Where it started: the branch it came from (null: main) and that branch's version then. */
  from: { branch: string | null; version: string };
  /** Milliseconds since the epoch. */
  createdAt: number;
}

/** A deleted branch. Its files stay until the writer empties the bin. */
export interface DeletedBranch extends BranchEntry {
  /** Milliseconds since the epoch. */
  deletedAt: number;
}

/** What main is called: the episode's script itself. */
export const MAIN_BRANCH = 'main';

export interface TrashEntry {
  node: ProjectNode;
  /** Where it was: the parent's id (null for the top level) and its position. */
  parent: string | null;
  index: number;
  /** Milliseconds since the epoch. */
  deletedAt: number;
}

export interface Manifest {
  format: number;
  id: string;
  /** A single script hides the series levels: its episode and notes sit at the top. */
  kind: 'script' | 'series';
  title: string;
  items: ProjectNode[];
  /** Deleted items. Their files stay until the writer empties the bin. */
  trash: TrashEntry[];
}

export const EPISODES_DIR = 'episodes';
export const NOTES_DIR = 'notes';

const NOTE_TITLES: Record<Exclude<NoteRole, 'other'>, string> = {
  bible: 'Series bible',
  characters: 'Characters',
  locations: 'Locations',
  research: 'Research',
};

function noteNode(role: Exclude<NoteRole, 'other'>, file: string): ProjectNode {
  return { id: newId(), kind: 'note', title: NOTE_TITLES[role], role, file };
}

/** The standard notes, with the file names they will get when first opened. */
function standardNotes(roles: ReadonlyArray<Exclude<NoteRole, 'other'>>): ProjectNode[] {
  const files: Record<string, string> = {
    bible: 'series-bible',
    characters: 'characters',
    locations: 'locations',
    research: 'research',
  };
  return roles.map((role) => noteNode(role, `${NOTES_DIR}/${files[role]}.takes`));
}

/** A single-script project: the script, then Characters, Locations and Research. */
export function newScriptManifest(title: string, scriptFile: string): Manifest {
  return {
    format: MANIFEST_FORMAT,
    id: newId(),
    kind: 'script',
    title,
    items: [
      { id: newId(), kind: 'episode', title, file: scriptFile },
      ...standardNotes(['characters', 'locations', 'research']),
    ],
    trash: [],
  };
}

/** A series: Season 1 with its first episode, then the series bible and the other notes. */
export function newSeriesManifest(title: string, episodeFile: string): Manifest {
  return {
    format: MANIFEST_FORMAT,
    id: newId(),
    kind: 'series',
    title,
    items: [
      {
        id: newId(),
        kind: 'season',
        title: 'Season 1',
        children: [
          { id: newId(), kind: 'episode', title: 'Pilot', number: '101', file: episodeFile },
        ],
      },
      ...standardNotes(['bible', 'characters', 'locations', 'research']),
    ],
    trash: [],
  };
}

/**
 * A single script becoming a series (it got a second episode): its episode goes
 * into Season 1 as 101, and a series bible joins the notes.
 */
export function toSeries(manifest: Manifest): Manifest {
  if (manifest.kind === 'series') return manifest;
  const top = manifest.items.filter((n) => n.kind === 'episode');
  const rest = manifest.items.filter((n) => n.kind !== 'episode');
  const season: ProjectNode = {
    id: newId(),
    kind: 'season',
    title: 'Season 1',
    children: top.map((n, i) => ({ ...n, number: n.number ?? String(101 + i) })),
  };
  const notes = rest.some((n) => n.role === 'bible')
    ? []
    : [noteNode('bible', newDocumentFile(manifest, NOTES_DIR, 'series-bible'))];
  return { ...manifest, kind: 'series', items: [season, ...notes, ...rest] };
}

// ---- Reading and writing --------------------------------------------------------

/** A file must stay inside the project folder. */
function isInside(file: string): boolean {
  return !file.startsWith('/') && !file.split('/').includes('..');
}

function isBranch(value: unknown): value is BranchEntry {
  if (!value || typeof value !== 'object') return false;
  const b = value as Partial<BranchEntry>;
  return (
    typeof b.id === 'string' &&
    typeof b.name === 'string' &&
    typeof b.file === 'string' &&
    isInside(b.file) &&
    typeof b.createdAt === 'number' &&
    !!b.from &&
    typeof b.from.version === 'string' &&
    (b.from.branch === null || typeof b.from.branch === 'string')
  );
}

function isNode(value: unknown): value is ProjectNode {
  if (!value || typeof value !== 'object') return false;
  const n = value as Partial<ProjectNode>;
  const kinds: NodeKind[] = ['season', 'folder', 'episode', 'note'];
  if (typeof n.id !== 'string' || typeof n.title !== 'string') return false;
  if (!kinds.includes(n.kind as NodeKind)) return false;
  if ((n.kind === 'episode' || n.kind === 'note') && typeof n.file !== 'string') return false;
  if (n.children !== undefined && !(Array.isArray(n.children) && n.children.every(isNode))) {
    return false;
  }
  if (n.branches !== undefined && !(Array.isArray(n.branches) && n.branches.every(isBranch))) {
    return false;
  }
  if (
    n.deletedBranches !== undefined &&
    !(
      Array.isArray(n.deletedBranches) &&
      n.deletedBranches.every((b) => isBranch(b) && typeof b.deletedAt === 'number')
    )
  ) {
    return false;
  }
  if (n.file !== undefined && !isInside(n.file)) return false;
  return true;
}

/** Reads takes.json. Throws a message a writer can act on. */
export function parseManifest(text: string): Manifest {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("This folder's takes.json is damaged.");
  }
  const m = value as Partial<Manifest>;
  if (!m || typeof m !== 'object' || typeof m.format !== 'number') {
    throw new Error("This folder's takes.json is not a Takes project.");
  }
  if (m.format > MANIFEST_FORMAT) {
    throw new Error('This project was saved by a newer version of Takes. Please update Takes.');
  }
  if (
    typeof m.id !== 'string' ||
    typeof m.title !== 'string' ||
    (m.kind !== 'script' && m.kind !== 'series') ||
    !Array.isArray(m.items) ||
    !m.items.every(isNode)
  ) {
    throw new Error("This folder's takes.json is damaged.");
  }
  const trash = Array.isArray(m.trash) ? m.trash.filter((t) => isNode(t?.node)) : [];
  return {
    format: m.format,
    id: m.id,
    kind: m.kind,
    title: m.title,
    items: m.items,
    trash,
  };
}

export function serializeManifest(manifest: Manifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

// ---- Finding --------------------------------------------------------------------

/** Every node in tree order, with its parent (null at the top), trash left out. */
export function* walk(
  nodes: readonly ProjectNode[],
  parent: ProjectNode | null = null,
): Generator<{ node: ProjectNode; parent: ProjectNode | null }> {
  for (const node of nodes) {
    yield { node, parent };
    if (node.children) yield* walk(node.children, node);
  }
}

export function findNode(manifest: Manifest, id: string): ProjectNode | null {
  for (const { node } of walk(manifest.items)) if (node.id === id) return node;
  return null;
}

/** The node and its ancestors, outermost first; empty if it isn't in the tree. */
export function pathTo(manifest: Manifest, id: string): ProjectNode[] {
  const search = (nodes: readonly ProjectNode[], trail: ProjectNode[]): ProjectNode[] => {
    for (const node of nodes) {
      if (node.id === id) return [...trail, node];
      if (node.children) {
        const found = search(node.children, [...trail, node]);
        if (found.length) return found;
      }
    }
    return [];
  };
  return search(manifest.items, []);
}

export function isDocument(node: ProjectNode): boolean {
  return node.kind === 'episode' || node.kind === 'note';
}

export function episodes(manifest: Manifest): ProjectNode[] {
  return [...walk(manifest.items)].map((w) => w.node).filter((n) => n.kind === 'episode');
}

/** "101 · Pilot", or just the title. */
export function nodeLabel(node: ProjectNode): string {
  return node.number ? `${node.number} · ${node.title}` : node.title;
}

/** Every file the manifest refers to, the bin's included (new files must not clash). */
export function usedFiles(manifest: Manifest): Set<string> {
  const files = new Set<string>();
  const add = (nodes: readonly ProjectNode[]) => {
    for (const { node } of walk(nodes)) {
      if (node.file) files.add(node.file.toLowerCase());
      for (const branch of [...(node.branches ?? []), ...(node.deletedBranches ?? [])]) {
        files.add(branch.file.toLowerCase());
      }
    }
  };
  add(manifest.items);
  add(manifest.trash.map((t) => t.node));
  return files;
}

// ---- Changing ------------------------------------------------------------------

/** Applies `fn` to the list holding `parent`'s children (the top level for null). */
function withChildren(
  manifest: Manifest,
  parent: string | null,
  fn: (children: ProjectNode[]) => ProjectNode[],
): Manifest {
  if (parent === null) return { ...manifest, items: fn([...manifest.items]) };
  let found = false;
  const visit = (nodes: readonly ProjectNode[]): ProjectNode[] =>
    nodes.map((node) => {
      if (node.id === parent) {
        found = true;
        return { ...node, children: fn([...(node.children ?? [])]) };
      }
      return node.children ? { ...node, children: visit(node.children) } : node;
    });
  const items = visit(manifest.items);
  if (!found) throw new Error('That folder is no longer in the project.');
  return { ...manifest, items };
}

/** Adds `node` under `parent` (null: the top level), at `index` or at the end. */
export function addNode(
  manifest: Manifest,
  parent: string | null,
  node: ProjectNode,
  index?: number,
): Manifest {
  return withChildren(manifest, parent, (children) => {
    children.splice(index ?? children.length, 0, node);
    return children;
  });
}

/** Changes a node's title (and an episode's number). */
export function renameNode(
  manifest: Manifest,
  id: string,
  title: string,
  number?: string,
): Manifest {
  const name = title.trim();
  if (!name) return manifest;
  const visit = (nodes: readonly ProjectNode[]): ProjectNode[] =>
    nodes.map((node) => {
      if (node.id === id) {
        const next: ProjectNode = { ...node, title: name };
        if (number !== undefined) {
          if (number.trim()) next.number = number.trim();
          else delete next.number;
        }
        return next;
      }
      return node.children ? { ...node, children: visit(node.children) } : node;
    });
  const renamed = { ...manifest, items: visit(manifest.items) };
  // A single script's project carries its script's name.
  const node = findNode(renamed, id);
  if (renamed.kind === 'script' && node?.kind === 'episode') renamed.title = name;
  return renamed;
}

/** Adds a branch to an episode. */
export function addBranch(manifest: Manifest, id: string, branch: BranchEntry): Manifest {
  return updateNode(manifest, id, (node) => ({
    ...node,
    branches: [...(node.branches ?? []), branch],
  }));
}

/** Applies `fn` to the node `id` in the tree (not the bin). */
function updateNode(
  manifest: Manifest,
  id: string,
  fn: (node: ProjectNode) => ProjectNode,
): Manifest {
  const visit = (nodes: readonly ProjectNode[]): ProjectNode[] =>
    nodes.map((node) => {
      if (node.id === id) return fn(node);
      return node.children ? { ...node, children: visit(node.children) } : node;
    });
  return { ...manifest, items: visit(manifest.items) };
}

/**
 * Why `name` can't name a branch of `node`, or null if it can. `except` is the
 * branch being renamed, which may keep its own name.
 */
export function branchNameProblem(node: ProjectNode, name: string, except?: string): string | null {
  const wanted = name.trim().toLocaleLowerCase();
  if (!wanted) return 'Give the branch a name.';
  if (wanted === MAIN_BRANCH) return '“main” is the script itself. Choose another name.';
  const taken = (node.branches ?? []).some(
    (b) => b.id !== except && b.name.trim().toLocaleLowerCase() === wanted,
  );
  if (taken) {
    return `There is already a branch called “${name.trim()}”.`;
  }
  return null;
}

/**
 * The file for a new branch of `node`, beside its own: "episodes/101-pilot.takes"
 * gives "episodes/101-pilot.branches/alt-ending.takes", then "…-2", "…-3".
 */
export function newBranchFile(
  manifest: Manifest,
  node: ProjectNode,
  name: string,
  taken: ReadonlySet<string> = new Set(),
): string {
  if (!node.file) throw new Error(`${node.title} has no script.`);
  const used = usedFiles(manifest);
  const base = `${node.file.replace(/\.takes$/i, '')}.branches/${slugify(name)}`;
  for (let n = 1; ; n++) {
    const file = `${n === 1 ? base : `${base}-${n}`}.takes`;
    if (!used.has(file.toLowerCase()) && !taken.has(file.toLowerCase())) return file;
  }
}

/** Renames a branch of episode `id`. Its file keeps its own name. */
export function renameBranch(
  manifest: Manifest,
  id: string,
  branch: string,
  name: string,
): Manifest {
  return updateNode(manifest, id, (node) => ({
    ...node,
    branches: (node.branches ?? []).map((b) => (b.id === branch ? { ...b, name: name.trim() } : b)),
  }));
}

/** Moves a branch of episode `id` to the bin. Its files stay where they are. */
export function deleteBranch(manifest: Manifest, id: string, branch: string): Manifest {
  return updateNode(manifest, id, (node) => {
    const entry = node.branches?.find((b) => b.id === branch);
    if (!entry) return node;
    return {
      ...node,
      branches: node.branches!.filter((b) => b !== entry),
      deletedBranches: [...(node.deletedBranches ?? []), { ...entry, deletedAt: Date.now() }],
    };
  });
}

/** Deleted branches of the episodes in the tree, with their episode. */
export function deletedBranches(
  manifest: Manifest,
): Array<{ episode: ProjectNode; branch: DeletedBranch }> {
  return [...walk(manifest.items)].flatMap(({ node }) =>
    (node.deletedBranches ?? []).map((branch) => ({ episode: node, branch })),
  );
}

/**
 * Puts a deleted branch back among its episode's branches, in the order they began.
 * If another branch has taken its name meanwhile, it becomes "alt-ending 2".
 */
export function restoreBranch(manifest: Manifest, branch: string): Manifest {
  const found = deletedBranches(manifest).find((d) => d.branch.id === branch);
  if (!found) return manifest;
  const { episode } = found;
  const { deletedAt: _, ...entry } = found.branch;
  let name = entry.name;
  for (let n = 2; branchNameProblem(episode, name); n++) name = `${entry.name} ${n}`;
  return updateNode(manifest, episode.id, (node) => ({
    ...node,
    branches: [...(node.branches ?? []), { ...entry, name }].sort(
      (a, b) => a.createdAt - b.createdAt,
    ),
    deletedBranches: node.deletedBranches!.filter((b) => b.id !== branch),
  }));
}

/** Points a document at another file (one that was never written). */
export function setDocumentFile(manifest: Manifest, id: string, file: string): Manifest {
  const visit = (nodes: readonly ProjectNode[]): ProjectNode[] =>
    nodes.map((node) => {
      if (node.id === id) return { ...node, file };
      return node.children ? { ...node, children: visit(node.children) } : node;
    });
  return { ...manifest, items: visit(manifest.items) };
}

function locate(
  manifest: Manifest,
  id: string,
): { parent: string | null; index: number; node: ProjectNode } | null {
  for (const { node, parent } of walk(manifest.items)) {
    if (node.id !== id) continue;
    const siblings = parent ? parent.children! : manifest.items;
    return { parent: parent?.id ?? null, index: siblings.indexOf(node), node };
  }
  return null;
}

/** Moves a node (and what's inside it) to the bin. Its files stay where they are. */
export function trashNode(manifest: Manifest, id: string): Manifest {
  const at = locate(manifest, id);
  if (!at) return manifest;
  const without = withChildren(manifest, at.parent, (children) =>
    children.filter((n) => n.id !== id),
  );
  const entry: TrashEntry = { ...at, deletedAt: Date.now() };
  return { ...without, trash: [...without.trash, entry] };
}

/** Puts a node back where it was (or at the top level if its folder is gone too). */
export function restoreNode(manifest: Manifest, id: string): Manifest {
  const entry = manifest.trash.find((t) => t.node.id === id);
  if (!entry) return manifest;
  const rest = { ...manifest, trash: manifest.trash.filter((t) => t !== entry) };
  const parent = entry.parent !== null && findNode(rest, entry.parent) ? entry.parent : null;
  return addNode(rest, parent, entry.node, parent === entry.parent ? entry.index : undefined);
}

/**
 * Whether a node can move into `parent` (null: the top level): only into a season or
 * a folder, never into itself; seasons stay at the top level.
 */
export function canMoveNode(manifest: Manifest, id: string, parent: string | null): boolean {
  const node = findNode(manifest, id);
  if (!node) return false;
  if (parent === null) return true;
  if (node.kind === 'season') return false;
  const path = pathTo(manifest, parent);
  const target = path.at(-1);
  if (!target || (target.kind !== 'season' && target.kind !== 'folder')) return false;
  return !path.some((n) => n.id === id);
}

/** Moves a node to `parent` at `index` (counted after taking it out), if it can go there. */
export function moveNode(
  manifest: Manifest,
  id: string,
  parent: string | null,
  index: number,
): Manifest {
  const at = locate(manifest, id);
  if (!at || !canMoveNode(manifest, id, parent)) return manifest;
  const without = withChildren(manifest, at.parent, (children) =>
    children.filter((n) => n.id !== id),
  );
  return addNode(without, parent, at.node, index);
}

// ---- Naming --------------------------------------------------------------------

/** "101 · Pilot" → "101-pilot". Keeps letters of any script; never empty. */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  // Names Windows reserves for devices.
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/.test(slug)) return `${slug}-1`;
  return slug || 'untitled';
}

/**
 * A file name in `dir` for a new document, unused by the manifest and by `taken`
 * (files that exist on disk): "episodes/101-pilot.takes", then "…-2", "…-3".
 */
export function newDocumentFile(
  manifest: Manifest,
  dir: string,
  name: string,
  taken: ReadonlySet<string> = new Set(),
  /** A file the new name may reuse: the document's own, when it is being renamed. */
  own?: string,
): string {
  const used = usedFiles(manifest);
  if (own) used.delete(own.toLowerCase());
  const base = `${dir}/${slugify(name)}`;
  for (let n = 1; ; n++) {
    const file = `${n === 1 ? base : `${base}-${n}`}.takes`;
    if (!used.has(file.toLowerCase()) && !taken.has(file.toLowerCase())) return file;
  }
}

/** The number for a new episode in `season`: one after its last ("103"), or "101" in Season 1. */
export function nextEpisodeNumber(manifest: Manifest, season: string | null): string {
  const siblings = season ? (findNode(manifest, season)?.children ?? []) : manifest.items;
  const numbers = siblings
    .filter((n) => n.kind === 'episode' && n.number && /^\d+$/.test(n.number))
    .map((n) => Number(n.number));
  if (numbers.length) return String(Math.max(...numbers) + 1);
  const seasons = manifest.items.filter((n) => n.kind === 'season');
  const position = season ? seasons.findIndex((n) => n.id === season) + 1 : 1;
  return `${Math.max(1, position)}01`;
}

/** "Season 2" after Season 1. */
export function nextSeasonTitle(manifest: Manifest): string {
  const count = manifest.items.filter((n) => n.kind === 'season').length;
  return `Season ${count + 1}`;
}
