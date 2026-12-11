/**
 * DocumentStore for a script, on the shared Loro block document (blockStore.ts).
 *
 * Script metadata: titlePage (plain value), settings (plain value), importedFrom
 * (file name, if the script began as an import). Elements carry optional
 * pageBreakBefore, centered, dual, sceneNumber, storyline and title (headings), and
 * kind, depth, title and storyline for comments. The timeline's storylines and
 * ideas are root lists of their own.
 *
 * The script is one flat list of elements, as in the editor: a scene is a heading and
 * what follows it, and the scene's id is its heading's id. Comments (notes, sections,
 * synopses, cut text) are elements of type "comment".
 */
import type { LoroDoc } from 'loro-crdt';
import {
  DEFAULT_SETTINGS,
  normalizeRuns,
  STORYLINE_COLORS,
  type Idea,
  type ScriptBlock,
  type ScriptComment,
  type ScriptDocument,
  type ScriptSettings,
  type Storyline,
  type TitlePageField,
} from '../screenplay/model';
import { LoroBlockStore, newDoc, openDoc, type BlockCodec } from './blockStore';
import type { DocumentStore } from './store';

export { decodeVersion, encodeVersion, FORMAT_VERSION, SESSION_GAP_SECONDS } from './blockStore';

const STORYLINES = 'storylines';
const IDEAS = 'ideas';

const scriptCodec: BlockCodec<ScriptBlock> = {
  write(block) {
    if (block.type === 'comment') {
      return {
        type: 'comment',
        runs: [{ text: block.text }],
        styled: false,
        attrs: {
          kind: block.kind,
          depth: block.depth,
          title: block.title || undefined,
          storyline: block.storyline || undefined,
        },
      };
    }
    return {
      type: block.type,
      runs: normalizeRuns(block.content),
      styled: true,
      attrs: {
        pageBreakBefore: block.pageBreakBefore || undefined,
        centered: block.centered || undefined,
        dual: block.dual || undefined,
        sceneNumber: block.sceneNumber,
        storyline: block.storyline || undefined,
        title: block.title || undefined,
      },
    };
  },
  read(fields) {
    if (fields.type === 'comment') {
      const block: ScriptBlock = {
        id: fields.id,
        type: 'comment',
        kind: (fields.get('kind') as ScriptComment['kind'] | undefined) ?? 'note',
        text: fields.plain(),
      };
      const depth = fields.get('depth') as number | undefined;
      if (depth) block.depth = depth;
      const title = fields.get('title') as string | undefined;
      if (title) block.title = title;
      const storyline = fields.get('storyline') as string | undefined;
      if (storyline) block.storyline = storyline;
      return block;
    }
    const block: ScriptBlock = {
      id: fields.id,
      type: fields.type as Exclude<ScriptBlock['type'], 'comment'>,
      content: fields.runs(),
    };
    if (fields.get('pageBreakBefore')) block.pageBreakBefore = true;
    if (fields.get('centered')) block.centered = true;
    if (fields.get('dual')) block.dual = true;
    const sceneNumber = fields.get('sceneNumber') as string | undefined;
    if (sceneNumber) block.sceneNumber = sceneNumber;
    const storyline = fields.get('storyline') as string | undefined;
    if (storyline) block.storyline = storyline;
    const title = fields.get('title') as string | undefined;
    if (title) block.title = title;
    return block;
  },
};

export class LoroDocumentStore
  extends LoroBlockStore<ScriptDocument, ScriptBlock>
  implements DocumentStore
{
  private constructor(doc: LoroDoc) {
    super(doc, scriptCodec);
  }

  protected wrap(doc: LoroDoc): this {
    return new LoroDocumentStore(doc) as this;
  }

  /** A new script, optionally from imported content (e.g. a Fountain file). */
  static create(
    content: ScriptDocument = { titlePage: [], blocks: [] },
    options: { settings?: ScriptSettings; importedFrom?: string } = {},
  ): LoroDocumentStore {
    const doc = newDoc({
      titlePage: content.titlePage,
      settings: { ...(options.settings ?? DEFAULT_SETTINGS) },
      importedFrom: options.importedFrom,
    });
    const store = new LoroDocumentStore(doc);
    store.begin(content.blocks, options.importedFrom);
    return store;
  }

  /** Opens the bytes of a .takes file. */
  static open(bytes: Uint8Array): LoroDocumentStore {
    return new LoroDocumentStore(openDoc(bytes, undefined, 'script'));
  }

  protected readFrom(doc: LoroDoc): ScriptDocument {
    const titlePage = (doc.getMap('meta').get('titlePage') ?? []) as unknown as TitlePageField[];
    return {
      titlePage: titlePage.map((f) => ({ key: f.key, lines: [...f.lines] })),
      blocks: this.readBlocks(doc),
      storylines: this.readStorylines(doc),
      ideas: this.readIdeas(doc),
    };
  }

  private readIdeas(doc: LoroDoc): Idea[] {
    return this.readRecords<Idea>(doc, IDEAS).map((i) => ({ id: i.id, text: i.text ?? '' }));
  }

  private readStorylines(doc: LoroDoc): Storyline[] {
    return this.readRecords<Storyline>(doc, STORYLINES).map((s) => ({
      id: s.id,
      name: s.name ?? '',
      description: s.description ?? '',
      // A colour from a newer Takes draws as grey here.
      color: STORYLINE_COLORS.includes(s.color) ? s.color : 'grey',
    }));
  }

  storylines(): Storyline[] {
    return this.readStorylines(this.doc);
  }

  setStorylines(storylines: readonly Storyline[]): void {
    this.writeRecords(STORYLINES, storylines);
  }

  ideas(): Idea[] {
    return this.readIdeas(this.doc);
  }

  setIdeas(ideas: readonly Idea[]): void {
    this.writeRecords(IDEAS, ideas);
  }

  settings(): ScriptSettings {
    const value = this.doc.getMap('meta').get('settings') as Partial<ScriptSettings> | undefined;
    return { ...DEFAULT_SETTINGS, ...value };
  }

  setTitlePage(fields: readonly TitlePageField[]): void {
    this.setMeta('titlePage', fields);
  }

  setSettings(settings: ScriptSettings): void {
    this.setMeta('settings', { ...settings });
  }
}
