/** Conversion between the script model and the ProseMirror document. */
import type { Node as PMNode } from 'prosemirror-model';
import {
  newId,
  type ScriptBlock,
  type ScriptComment,
  type ScriptElement,
} from '../screenplay/model';
import { isElementNode, schema } from './schema';
import { changedWindow, nodeRuns, runsToNodes } from './shared';

export function blocksToDoc(blocks: readonly ScriptBlock[]): PMNode {
  const children: PMNode[] = blocks.map((block) => {
    if (block.type === 'comment') {
      return schema.nodes.comment!.create({
        id: block.id,
        kind: block.kind,
        text: block.text,
        depth: block.depth ?? null,
        title: block.title ?? null,
        storyline: block.storyline ?? null,
      });
    }
    const attrs: Record<string, unknown> = {
      id: block.id,
      pageBreakBefore: !!block.pageBreakBefore,
    };
    if (block.type === 'sceneHeading') {
      attrs.sceneNumber = block.sceneNumber ?? null;
      attrs.storyline = block.storyline ?? null;
      attrs.title = block.title ?? null;
    }
    if (block.type === 'action' || block.type === 'general') attrs.centered = !!block.centered;
    if (block.type === 'character') attrs.dual = !!block.dual;
    return schema.nodes[block.type]!.create(attrs, runsToNodes(schema, block.content));
  });
  // A script always has somewhere to type.
  if (!children.some((n) => isElementNode(n.type.name))) {
    children.push(schema.nodes.sceneHeading!.create({ id: newId() }));
  }
  return schema.nodes.doc!.create(null, children);
}

/** The script element or comment a top-level node stands for; null for anything else. */
function nodeToBlock(node: PMNode): ScriptBlock | null {
  const id = (node.attrs.id as string | null) ?? newId();
  if (node.type.name === 'comment') {
    const block: ScriptBlock = {
      id,
      type: 'comment',
      kind: node.attrs.kind as ScriptComment['kind'],
      text: node.attrs.text as string,
    };
    if (node.attrs.depth) block.depth = node.attrs.depth as number;
    if (node.attrs.title) block.title = node.attrs.title as string;
    if (node.attrs.storyline) block.storyline = node.attrs.storyline as string;
    return block;
  }
  if (!isElementNode(node.type.name)) return null;
  const element: ScriptElement = { id, type: node.type.name, content: nodeRuns(node) };
  if (node.attrs.pageBreakBefore) element.pageBreakBefore = true;
  if (node.attrs.centered) element.centered = true;
  if (node.attrs.dual) element.dual = true;
  if (node.attrs.sceneNumber) element.sceneNumber = node.attrs.sceneNumber as string;
  if (node.attrs.storyline) element.storyline = node.attrs.storyline as string;
  if (node.attrs.title) element.title = node.attrs.title as string;
  return element;
}

/** Blocks of the top-level nodes [from, to). */
function blocksIn(doc: PMNode, from: number, to: number): ScriptBlock[] {
  const blocks: ScriptBlock[] = [];
  for (let i = from; i < to; i++) {
    const block = nodeToBlock(doc.child(i));
    if (block) blocks.push(block);
  }
  return blocks;
}

export function docToBlocks(doc: PMNode): ScriptBlock[] {
  return blocksIn(doc, 0, doc.childCount);
}

/** Blocks [from, to) of the old document were replaced by `blocks`. */
export interface BlockChange {
  from: number;
  to: number;
  blocks: ScriptBlock[];
}

/** What changed between two versions of the document, as one window of blocks. */
export function changedBlocks(before: PMNode, after: PMNode): BlockChange | null {
  const window = changedWindow(before, after);
  return (
    window && { from: window.from, to: window.to, blocks: blocksIn(after, window.from, window.end) }
  );
}
