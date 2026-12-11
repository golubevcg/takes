import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage, storageDisk, type Disk } from '../files/disk';
import { parseFountain } from '../screenplay/fountain/parse';
import { writeFountain } from '../screenplay/fountain/write';
import type { ScriptElement } from '../screenplay/model';
import { LoroDocumentStore } from './loroStore';
import { LoroNoteStore } from './noteStore';
import {
  AUTOSAVE_IDLE_MS,
  AUTOSAVE_MAX_MS,
  DocumentSession,
  withExtension,
  type CopyWriter,
} from './session';
import type { DocumentStore } from './store';

const PILOT = 'INT. BOATHOUSE - NIGHT\n\nMaya waits.\n';
const PATH = '/Low Tide/episodes/script.takes';
const openScript = (bytes: Uint8Array) => LoroDocumentStore.open(bytes);
const fountainCopy: CopyWriter<DocumentStore> = (path, store) => ({
  path: withExtension(path, '.fountain'),
  text: writeFountain(store.read()),
});

function setup() {
  const storage = memoryStorage();
  const disk = storageDisk(storage);
  const writes: string[] = [];
  const counting: Disk = {
    ...disk,
    writeBytes: (path, bytes) => (writes.push(path), disk.writeBytes(path, bytes)),
  };
  return { storage, disk: counting, writes };
}

function script(): DocumentStore {
  return LoroDocumentStore.create(parseFountain(PILOT), { importedFrom: 'Pilot.fountain' });
}

/** Types into the first action of the script. */
function edit(session: DocumentSession<DocumentStore>, text: string) {
  const blocks = session.store.read().blocks;
  const index = blocks.findIndex((b) => b.type === 'action');
  const block = blocks[index] as ScriptElement;
  session.store.replaceBlocks(index, index + 1, [{ ...block, content: [{ text }] }]);
}

describe('DocumentSession', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('writes a new document straight away, with its plain-text copy', async () => {
    const { disk, storage } = setup();
    const session = await DocumentSession.create(disk, PATH, script(), { copy: fountainCopy });
    expect(storage.keys().sort()).toEqual([withExtension(PATH, '.fountain'), PATH]);
    expect(await disk.readText(withExtension(PATH, '.fountain'))).toContain('Maya waits.');
    const reopened = await DocumentSession.open(disk, PATH, openScript);
    expect(reopened.store.read()).toEqual(session.store.read());
    expect(reopened.store.importedFrom()).toBe('Pilot.fountain');
  });

  it('autosaves after a pause in typing, and at least every few seconds', async () => {
    const { disk, writes } = setup();
    const saved: number[] = [];
    const session = await DocumentSession.create(disk, PATH, script(), {
      events: { onSaved: (at) => saved.push(at) },
    });
    writes.length = 0;
    saved.length = 0;

    edit(session, 'Maya waits. And waits.');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_IDLE_MS - 100);
    expect(writes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(200);
    expect(writes).toHaveLength(1);

    // Typing without a pause still saves within the maximum wait.
    for (let t = 0; t < AUTOSAVE_MAX_MS + 1000; t += 500) {
      edit(session, `Maya waits ${t}.`);
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(writes.length).toBeGreaterThanOrEqual(2);
    expect(saved.length).toBe(writes.length);

    edit(session, 'Last words.');
    await session.flush();
    const reopened = await DocumentSession.open(disk, PATH, openScript);
    expect(reopened.store.read()).toEqual(session.store.read());
  });

  it('keeps saving to where its file moved', async () => {
    const { disk } = setup();
    const session = await DocumentSession.create(disk, PATH, script(), { copy: fountainCopy });
    await disk.moveDir('/Low Tide', '/Scripts/Low Tide');
    session.relocate('/Scripts/Low Tide/episodes/script.takes');
    edit(session, 'Maya runs.');
    await session.flush();
    expect(await disk.readText('/Scripts/Low Tide/episodes/script.fountain')).toContain(
      'Maya runs.',
    );
    expect(await disk.exists('/Low Tide')).toBe(false);
  });

  it('stops saving once closed', async () => {
    const { disk, writes } = setup();
    const session = await DocumentSession.create(disk, PATH, script());
    await session.closeAndFlush();
    writes.length = 0;
    edit(session, 'After closing.');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MAX_MS);
    expect(writes).toEqual([]);
  });

  it('reports a failed save and tries again on the next change', async () => {
    const { disk } = setup();
    let fail = false;
    const errors: string[] = [];
    const flaky: Disk = {
      ...disk,
      writeBytes: (path, bytes) =>
        fail ? Promise.reject(new Error('Disk full.')) : disk.writeBytes(path, bytes),
    };
    const session = await DocumentSession.create(flaky, PATH, script(), {
      events: { onError: (m) => errors.push(m) },
    });
    fail = true;
    edit(session, 'Not yet.');
    await session.flush();
    expect(errors).toEqual(['Disk full.']);
    fail = false;
    edit(session, 'Saved at last.');
    await session.flush();
    const reopened = await DocumentSession.open(disk, PATH, openScript);
    expect(JSON.stringify(reopened.store.read())).toContain('Saved at last.');
  });

  it('refuses files that are not of its kind, naming them', async () => {
    const { disk } = setup();
    await disk.writeBytes('/Scripts/notes.takes', new Uint8Array([1, 2, 3]));
    await expect(DocumentSession.open(disk, '/Scripts/notes.takes', openScript)).rejects.toThrow(
      /notes\.takes/,
    );
    // A note is not a script, and a script is not a note.
    await disk.writeBytes('/Scripts/bible.takes', LoroNoteStore.create().export());
    await expect(DocumentSession.open(disk, '/Scripts/bible.takes', openScript)).rejects.toThrow(
      /not a Takes script/,
    );
    await expect(
      DocumentSession.open(disk, PATH.replace('script', 'x'), (b) => LoroNoteStore.open(b)),
    ).rejects.toThrow();
    await disk.writeBytes('/Scripts/pilot.takes', script().export());
    await expect(
      DocumentSession.open(disk, '/Scripts/pilot.takes', (b) => LoroNoteStore.open(b)),
    ).rejects.toThrow(/not a Takes note/);
  });
});
