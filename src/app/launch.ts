/**
 * What the app shows at launch, and the disk it uses. The project open when the
 * app last closed (named or untitled) reopens at the document that was open;
 * otherwise the start screen shows. In development a first launch opens the
 * synthetic sample instead: add ?empty for a blank script, or ?sample for a fresh
 * copy of the sample.
 */
import { isTauri } from '@tauri-apps/api/core';
import { nativeDisk, storageDisk, type Disk, type RecentList } from '../files/disk';
import { findNode, isDocument, walk, type ProjectNode } from '../project/manifest';
import { ProjectSession, type NoteSession, type ScriptSession } from '../project/project';
import { devStart, sampleDocument, SAMPLE_NAME } from './dev';

export const disk: Disk = isTauri() ? nativeDisk : storageDisk(window.localStorage);

/** An open document of a project. */
export type OpenedDocument =
  | { kind: 'script'; session: ScriptSession; branch: string | null }
  | { kind: 'note'; session: NoteSession };

/** A project ready to show, and the document to show first. */
export interface OpenProject {
  project: ProjectSession;
  node: ProjectNode | null;
  /** The node's document, when it is already open. */
  document?: OpenedDocument;
}

export interface Launch {
  /** Null: show the start screen. */
  open: OpenProject | null;
  recent: RecentList;
  /** Why the last project didn't reopen, if it was a named one that couldn't be read. */
  problem: string | null;
}

const LAST_NODE = 'takes.lastNode:';
/** The branch each episode was on: one writer's choice, so kept beside the app, not in the project. */
const BRANCH = 'takes.branch:';

/** Remembers which document was open in a project, to reopen it there. */
export function rememberNode(project: ProjectSession, node: ProjectNode): void {
  try {
    window.localStorage.setItem(LAST_NODE + project.manifest.id, node.id);
  } catch {
    // Not remembering is harmless: the project opens at its first episode.
  }
}

/** The document to show when a project opens: the one open last time, else the first episode. */
export function firstNode(project: ProjectSession): ProjectNode | null {
  const { manifest } = project;
  const last = window.localStorage.getItem(LAST_NODE + manifest.id);
  const remembered = last ? findNode(manifest, last) : null;
  if (remembered && isDocument(remembered)) return remembered;
  const nodes = [...walk(manifest.items)].map((w) => w.node);
  return nodes.find((n) => n.kind === 'episode') ?? nodes.find(isDocument) ?? null;
}

/** Remembers which branch of an episode is open (null: main), to reopen it there. */
export function rememberBranch(
  project: ProjectSession,
  node: ProjectNode,
  branch: string | null,
): void {
  const key = `${BRANCH}${project.manifest.id}:${node.id}`;
  try {
    if (branch === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, branch);
  } catch {
    // Not remembering is harmless: the episode opens on main.
  }
}

/** The branch of an episode to open: the one open last time, if it is still there, else main. */
export function currentBranch(project: ProjectSession, node: ProjectNode): string | null {
  const id = window.localStorage.getItem(`${BRANCH}${project.manifest.id}:${node.id}`);
  return id && project.branches(node).some((b) => b.id === id) ? id : null;
}

/** Opens a document of the project, creating its file if it was never written. */
export async function openDocument(
  project: ProjectSession,
  node: ProjectNode,
  branch: string | null = node.kind === 'episode' ? currentBranch(project, node) : null,
): Promise<OpenedDocument> {
  return node.kind === 'episode'
    ? { kind: 'script', session: await project.openScript(node, branch), branch }
    : { kind: 'note', session: await project.openNote(node) };
}

/** The project with the document it opens at. */
async function withDocument(project: ProjectSession): Promise<OpenProject> {
  const node = firstNode(project);
  if (!node) return { project, node: null };
  try {
    return { project, node, document: await openDocument(project, node) };
  } catch {
    // The writer sees the tree and can choose another document.
    return { project, node: null };
  }
}

function withScript(project: ProjectSession, script: ScriptSession): OpenProject {
  return {
    project,
    node: project.manifest.items[0]!,
    document: { kind: 'script', session: script, branch: null },
  };
}

async function newSample(): Promise<OpenProject> {
  const { project, script } = await ProjectSession.createScript(disk, {
    title: 'Low Tide',
    content: sampleDocument(),
    importedFrom: SAMPLE_NAME,
  });
  return withScript(project, script);
}

export async function startSession(): Promise<Launch> {
  const recent = await disk.recentProjects();
  // import.meta.env.DEV is replaced at build time, so production drops the sample.
  if (import.meta.env.DEV) {
    const dev = devStart();
    if (dev === 'empty') {
      const { project, script } = await ProjectSession.createScript(disk);
      return { open: withScript(project, script), recent, problem: null };
    }
    if (dev === 'sample') return { open: await newSample(), recent, problem: null };
  }

  let problem: string | null = null;
  if (recent.last) {
    try {
      const project = await ProjectSession.open(disk, recent.last);
      return { open: await withDocument(project), recent, problem };
    } catch (error) {
      // A missing untitled project was discarded or cleaned up; a missing named one moved.
      if (!recent.last.startsWith(await disk.untitledDir())) {
        problem = error instanceof Error ? error.message : String(error);
      }
      await disk.forgetProject(recent.last);
    }
  }
  if (import.meta.env.DEV) return { open: await newSample(), recent, problem };
  return { open: null, recent: await disk.recentProjects(), problem };
}
