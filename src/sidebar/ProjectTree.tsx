import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import {
  canMoveNode,
  deletedBranches,
  findNode,
  nodeLabel,
  pathTo,
  type Manifest,
  type ProjectNode,
} from '../project/manifest';
import {
  BookIcon,
  BranchIcon,
  ChevronIcon,
  DocumentIcon,
  EmptyDocumentIcon,
  FolderIcon,
  NotesIcon,
  PersonIcon,
  PinIcon,
  TrashIcon,
} from '../shell/icons';

/** What a row shows on its right: "58 pp", "Empty", a count. */
export interface RowStatus {
  text: string;
  /** Nothing written yet: drawn with a dashed page. */
  empty?: boolean;
}

/** The tree's own rows beside the manifest's nodes. */
export const PROJECT_ROW = 'project';
const BIN_ROW = 'bin';
/** A deleted branch in the bin: this, then the branch's id. */
export const DELETED_BRANCH_ROW = 'deleted-branch:';

export interface ProjectTreeProps {
  manifest: Manifest;
  /** The document open in the editor. */
  openId: string | null;
  statusOf: (node: ProjectNode) => RowStatus | null;
  /** The row being renamed, by node id (or PROJECT_ROW). */
  editing: string | null;
  onEditingChange: (id: string | null) => void;
  onOpen: (node: ProjectNode) => void;
  /** A new name for a node, or for the project (PROJECT_ROW). */
  onRename: (id: string, title: string, number?: string) => void;
  onDelete: (node: ProjectNode) => void;
  onRestore: (id: string) => void;
  /** Moves a node into `parent` (null: the top level) at `index`, counted without it. */
  onMove: (id: string, parent: string | null, index: number) => void;
  /** The context menu for a row (right click, Shift+F10 or the Menu key). */
  onContextMenu: (
    row: { id: string; node: ProjectNode | null; trashed: boolean },
    at: { x: number; y: number },
  ) => void;
}

interface Row {
  /** Node id, PROJECT_ROW, BIN_ROW. */
  id: string;
  node: ProjectNode | null;
  depth: number;
  label: string;
  parent: string | null;
  expandable: boolean;
  expanded: boolean;
  trashed: boolean;
  /** The first note after the seasons and episodes: a little space above. */
  gap?: boolean;
}

/** Where a dragged row lands: shown against `target`, done as parent and index. */
interface TreeDrop {
  target: string;
  place: 'before' | 'after' | 'into';
  parent: string | null;
  index: number;
}

interface TreeDrag {
  id: string;
  pointerId: number;
  startY: number;
  moving: boolean;
  drop: TreeDrop | null;
}

/** How far the pointer must travel before a press becomes a drag. */
const DRAG_THRESHOLD = 4;

const holdsOthers = (node: ProjectNode | null) =>
  node?.kind === 'season' || node?.kind === 'folder';

function iconOf(node: ProjectNode | null, id: string, status: RowStatus | null): ReactNode {
  if (id === BIN_ROW) return <TrashIcon size={16} />;
  if (id.startsWith(DELETED_BRANCH_ROW)) return <BranchIcon size={16} />;
  if (!node || node.kind === 'season' || node.kind === 'folder') return <FolderIcon size={16} />;
  if (node.kind === 'episode') {
    return status?.empty ? <EmptyDocumentIcon size={16} /> : <DocumentIcon size={16} />;
  }
  switch (node.role) {
    case 'bible':
      return <BookIcon size={16} />;
    case 'characters':
      return <PersonIcon size={16} />;
    case 'locations':
      return <PinIcon size={16} />;
    default:
      return <NotesIcon size={16} />;
  }
}

/**
 * The project's tree: a series as its folder with seasons, episodes and
 * notes; a single script without the series levels. Deleted items wait in a bin at
 * the bottom. WAI-ARIA tree: one Tab stop; arrows move, open and close; Enter opens;
 * F2 renames; Delete moves to the bin. Items move by dragging (pointer events: the
 * webviews don't all pass HTML drag and drop), or Alt+arrows.
 */
export function ProjectTree(props: ProjectTreeProps) {
  const { manifest, openId, statusOf, editing } = props;
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set([BIN_ROW]));
  const [focused, setFocused] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<TreeDrag | null>(null);
  /** After a drag, the click that ends it doesn't open the item. */
  const dragged = useRef(false);
  const [drop, setDrop] = useState<{ id: string; at: TreeDrop | null } | null>(null);

  const rows: Row[] = [];
  const add = (nodes: readonly ProjectNode[], depth: number, parent: string | null) => {
    const top = parent === null || parent === PROJECT_ROW;
    for (const [i, node] of nodes.entries()) {
      const gap = top && i > 0 && node.kind === 'note' && nodes[i - 1]!.kind !== 'note';
      const expandable = !!node.children;
      const expanded = expandable && !collapsed.has(node.id);
      rows.push({
        id: node.id,
        node,
        depth,
        label: nodeLabel(node),
        parent,
        expandable,
        expanded,
        trashed: false,
        gap,
      });
      if (expanded) add(node.children!, depth + 1, node.id);
    }
  };
  if (manifest.kind === 'series') {
    const expanded = !collapsed.has(PROJECT_ROW);
    rows.push({
      id: PROJECT_ROW,
      node: null,
      depth: 0,
      label: manifest.title,
      parent: null,
      expandable: true,
      expanded,
      trashed: false,
    });
    if (expanded) add(manifest.items, 1, PROJECT_ROW);
  } else {
    add(manifest.items, 0, null);
  }
  // Deleted items and deleted branches (of episodes still in the tree), newest first.
  const binned = [
    ...manifest.trash.map((entry) => ({
      at: entry.deletedAt,
      id: entry.node.id,
      node: entry.node,
      label: nodeLabel(entry.node),
    })),
    ...deletedBranches(manifest).map(({ episode, branch }) => ({
      at: branch.deletedAt,
      id: `${DELETED_BRANCH_ROW}${branch.id}`,
      node: null,
      label: `${branch.name} (${nodeLabel(episode)})`,
    })),
  ].sort((a, b) => b.at - a.at);
  if (binned.length) {
    const expanded = !collapsed.has(BIN_ROW);
    rows.push({
      id: BIN_ROW,
      node: null,
      depth: 0,
      label: 'Deleted',
      parent: null,
      expandable: true,
      expanded,
      trashed: false,
    });
    if (expanded) {
      for (const entry of binned) {
        rows.push({
          id: entry.id,
          node: entry.node,
          depth: 1,
          label: entry.label,
          parent: BIN_ROW,
          expandable: false,
          expanded: false,
          trashed: true,
        });
      }
    }
  }

  // The one Tab stop: the row last focused, else the open document, else the first row.
  const tabStop =
    rows.find((r) => r.id === focused)?.id ?? rows.find((r) => r.id === openId)?.id ?? rows[0]?.id;

  const focusRow = (id: string) => {
    setFocused(id);
    ref.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)?.focus();
  };

  const toggle = (id: string, open?: boolean) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (open ?? next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  function activate(row: Row) {
    if (row.trashed || !row.node) {
      if (row.expandable) toggle(row.id);
      return;
    }
    if (row.node.file) props.onOpen(row.node);
    else if (row.expandable) toggle(row.id);
  }

  function menuAt(row: Row, element: HTMLElement) {
    const rect = element.getBoundingClientRect();
    props.onContextMenu(
      { id: row.id, node: row.node, trashed: row.trashed },
      { x: rect.left + 24, y: rect.bottom },
    );
  }

  // ---- Moving ----------------------------------------------------------------------

  const childrenOf = (parent: string | null): readonly ProjectNode[] =>
    parent === null ? manifest.items : (findNode(manifest, parent)?.children ?? []);
  const parentOf = (row: Row) => (row.parent === PROJECT_ROW ? null : row.parent);

  /** `id` into `parent` at `index` of its list as it is now, if it can go there. */
  function landing(
    id: string,
    parent: string | null,
    index: number,
    target: string,
    place: TreeDrop['place'],
  ): TreeDrop | null {
    if (!canMoveNode(manifest, id, parent)) return null;
    const from = childrenOf(parent).findIndex((n) => n.id === id);
    return { target, place, parent, index: from >= 0 && from < index ? index - 1 : index };
  }

  /**
   * Where `id` lands with the pointer at `y`: before or after a row (its top or bottom
   * half), or into a season or folder (its middle).
   */
  function dropAt(id: string, y: number): TreeDrop | null {
    for (const el of ref.current?.querySelectorAll<HTMLElement>('[data-index]') ?? []) {
      const rect = el.getBoundingClientRect();
      if (y < rect.top || y >= rect.bottom) continue;
      const row = rows[Number(el.dataset.index)];
      if (!row || row.trashed || row.id === BIN_ROW || row.id === id) return null;
      if (row.id === PROJECT_ROW) return landing(id, null, manifest.items.length, row.id, 'into');
      const f = (y - rect.top) / rect.height;
      if (holdsOthers(row.node) && f >= 0.25 && f <= 0.75) {
        return landing(id, row.id, childrenOf(row.id).length, row.id, 'into');
      }
      // Just below an open folder is its first place.
      if (f > 0.5 && row.expanded) return landing(id, row.id, 0, row.id, 'after');
      const parent = parentOf(row);
      const at = childrenOf(parent).findIndex((n) => n.id === row.id);
      return landing(id, parent, f < 0.5 ? at : at + 1, row.id, f < 0.5 ? 'before' : 'after');
    }
    return null;
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>, row: Row) {
    if (event.button !== 0 || editing || !row.node || row.trashed) return;
    drag.current = {
      id: row.id,
      pointerId: event.pointerId,
      startY: event.clientY,
      moving: false,
      drop: null,
    };
    dragged.current = false;
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    if (!d.moving) {
      if (Math.abs(event.clientY - d.startY) < DRAG_THRESHOLD) return;
      d.moving = true;
      // From here the row gets the pointer wherever it goes.
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const list = ref.current?.closest<HTMLElement>('.sidebar-scroll');
    if (list) {
      const rect = list.getBoundingClientRect();
      if (event.clientY < rect.top + 24) list.scrollBy(0, -8);
      else if (event.clientY > rect.bottom - 24) list.scrollBy(0, 8);
    }
    d.drop = dropAt(d.id, event.clientY);
    setDrop({ id: d.id, at: d.drop });
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    drag.current = null;
    if (!d.moving) return;
    dragged.current = true;
    setDrop(null);
    if (d.drop) props.onMove(d.id, d.drop.parent, d.drop.index);
  }

  function cancelDrag() {
    drag.current = null;
    setDrop(null);
  }

  /** Alt+Up/Down: past a neighbour; Alt+Left: out of its folder; Alt+Right: into the folder above. */
  function moveByKey(row: Row, key: string): void {
    if (!row.node || row.trashed) return;
    const parent = parentOf(row);
    const list = childrenOf(parent);
    const at = list.findIndex((n) => n.id === row.id);
    let to: { parent: string | null; index: number } | null = null;
    if (key === 'ArrowUp' && at > 0) to = { parent, index: at - 1 };
    if (key === 'ArrowDown' && at < list.length - 1) to = { parent, index: at + 1 };
    if (key === 'ArrowLeft' && parent !== null) {
      const outer = pathTo(manifest, parent).at(-2)?.id ?? null;
      to = { parent: outer, index: childrenOf(outer).findIndex((n) => n.id === parent) + 1 };
    }
    const above = list[at - 1];
    if (key === 'ArrowRight' && above && holdsOthers(above)) {
      to = { parent: above.id, index: above.children?.length ?? 0 };
      toggle(above.id, true);
    }
    if (!to || !canMoveNode(manifest, row.id, to.parent)) return;
    props.onMove(row.id, to.parent, to.index);
    requestAnimationFrame(() => focusRow(row.id));
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>, row: Row, index: number) {
    if (editing) return;
    if (event.altKey && event.key.startsWith('Arrow')) {
      event.preventDefault();
      event.stopPropagation();
      return moveByKey(row, event.key);
    }
    const go = (i: number) => {
      const target = rows[Math.max(0, Math.min(rows.length - 1, i))];
      if (target) focusRow(target.id);
    };
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    switch (event.key) {
      case 'ArrowDown':
        handled();
        return go(index + 1);
      case 'ArrowUp':
        handled();
        return go(index - 1);
      case 'Home':
        handled();
        return go(0);
      case 'End':
        handled();
        return go(rows.length - 1);
      case 'ArrowRight':
        handled();
        if (row.expandable && !row.expanded) return toggle(row.id, true);
        if (row.expanded) return go(index + 1);
        return;
      case 'ArrowLeft':
        handled();
        if (row.expanded) return toggle(row.id, false);
        if (row.parent) return focusRow(row.parent);
        return;
      case 'Enter':
      case ' ':
        handled();
        return activate(row);
      case 'F2':
        if (row.id === BIN_ROW || row.trashed) return;
        handled();
        return props.onEditingChange(row.id);
      case 'Delete':
      case 'Backspace':
        if (!row.node || row.trashed) return;
        handled();
        go(index + 1 < rows.length ? index + 1 : index - 1);
        return props.onDelete(row.node);
      case 'ContextMenu':
        handled();
        return menuAt(row, event.currentTarget);
      case 'F10':
        if (!event.shiftKey) return;
        handled();
        return menuAt(row, event.currentTarget);
    }
  }

  return (
    <div ref={ref} className="tree" role="tree" aria-label="Project">
      {rows.map((row, index) => {
        const status = row.node && !row.trashed ? statusOf(row.node) : null;
        const isOpen = row.node !== null && row.id === openId && !row.trashed;
        return (
          <div
            key={`${row.trashed ? 'trash:' : ''}${row.id}`}
            data-row={row.id}
            data-index={index}
            data-drop={drop?.at?.target === row.id ? drop.at.place : undefined}
            data-moving={drop?.id === row.id ? '' : undefined}
            aria-keyshortcuts={
              row.node && !row.trashed
                ? 'Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight'
                : undefined
            }
            className={[
              'tree-row',
              row.id === PROJECT_ROW && 'tree-project',
              row.trashed && 'tree-trashed',
              row.gap && 'tree-gap',
            ]
              .filter(Boolean)
              .join(' ')}
            role="treeitem"
            aria-level={row.depth + 1}
            aria-expanded={row.expandable ? row.expanded : undefined}
            aria-selected={isOpen}
            aria-current={isOpen ? 'page' : undefined}
            tabIndex={row.id === tabStop ? 0 : -1}
            style={{ '--depth': row.depth } as CSSProperties}
            onFocus={() => setFocused(row.id)}
            onClick={() => {
              if (dragged.current) {
                dragged.current = false;
                return;
              }
              activate(row);
            }}
            onPointerDown={(event) => onPointerDown(event, row)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={cancelDrag}
            onDoubleClick={() => {
              if (row.id !== BIN_ROW && !row.trashed) props.onEditingChange(row.id);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              focusRow(row.id);
              props.onContextMenu(
                { id: row.id, node: row.node, trashed: row.trashed },
                { x: event.clientX, y: event.clientY },
              );
            }}
            onKeyDown={(event) => onKeyDown(event, row, index)}
          >
            {row.expandable ? (
              <span
                className="tree-chevron"
                aria-hidden="true"
                onClick={(event) => {
                  event.stopPropagation();
                  toggle(row.id);
                }}
              >
                <ChevronIcon size={14} />
              </span>
            ) : null}
            <span className="tree-icon" aria-hidden="true">
              {iconOf(row.node, row.id, status)}
            </span>
            {editing === row.id && !row.trashed ? (
              <RenameInput
                initial={row.label}
                onDone={(text) => {
                  // Focus first: App may move it on, to a new document's text.
                  focusRow(row.id);
                  // Rename before editing ends: a new document opens under its new name.
                  if (text !== null && text.trim() !== row.label) {
                    const match = row.node?.number ? /^\s*(\S+)\s+·\s+(.+)$/.exec(text) : null;
                    if (match) props.onRename(row.id, match[2]!, match[1]);
                    else props.onRename(row.id, text);
                  }
                  props.onEditingChange(null);
                }}
              />
            ) : (
              <span className="tree-label">{row.label}</span>
            )}
            {row.trashed ? (
              <button
                type="button"
                className="tree-restore"
                tabIndex={-1}
                onClick={(event) => {
                  event.stopPropagation();
                  props.onRestore(row.id);
                }}
              >
                Put back
              </button>
            ) : row.id === BIN_ROW ? (
              <span className="tree-status">{binned.length}</span>
            ) : (
              status?.text && <span className="tree-status">{status.text}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function RenameInput({
  initial,
  onDone,
}: {
  initial: string;
  onDone: (text: string | null) => void;
}) {
  const done = useRef(false);
  const finish = (text: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(text);
  };
  return (
    <input
      className="tree-rename"
      aria-label="Name"
      defaultValue={initial}
      // Renaming starts typing at once.
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') finish(event.currentTarget.value);
        if (event.key === 'Escape') finish(null);
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
    />
  );
}
