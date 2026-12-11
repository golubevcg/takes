/**
 * Dialogs for projects: opening a project folder, importing a script, choosing
 * where to save, and messages. In the desktop app the file dialogs run on the Rust
 * side, which then lets the page use what was chosen (src-tauri/src/scope.rs). In a
 * plain browser (development, tests) they are prompts and a file picker over the
 * localStorage disk from disk.ts.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { fileName, type Disk } from './disk';

export interface ImportFile {
  path: string;
  name: string;
  /** A Fountain or Final Draft file, or a single .takes script from before projects. */
  kind: 'takes' | 'fountain' | 'fdx';
}

function kindOf(name: string): ImportFile['kind'] {
  if (/\.takes$/i.test(name)) return 'takes';
  return /\.fdx$/i.test(name) ? 'fdx' : 'fountain';
}

/** Asks for a project folder to open. Null when cancelled. */
export async function chooseProjectFolder(): Promise<string | null> {
  if (isTauri()) return invoke<string | null>('choose_project_folder');
  const path = window.prompt('Open the project folder', '/Documents/')?.trim();
  return path ? path.replace(/\/+$/, '') : null;
}

/** Asks for a Fountain or Final Draft file (or a .takes script) to import. Null when cancelled. */
export async function chooseImportFile(disk: Disk): Promise<ImportFile | null> {
  if (isTauri()) {
    const path = await invoke<string | null>('choose_import_file');
    if (!path) return null;
    const name = fileName(path);
    return { path, name, kind: kindOf(name) };
  }
  // Browser: copy the picked file onto the localStorage disk and import it from there.
  const file = await browserPick();
  if (!file) return null;
  const path = `/Imported/${file.name}`;
  const kind = kindOf(file.name);
  if (kind === 'takes') await disk.writeBytes(path, new Uint8Array(await file.arrayBuffer()));
  else await disk.writeText(path, await file.text());
  return { path, name: file.name, kind };
}

/** Asks where to save a project: the new folder's path. Null when cancelled. */
export async function chooseProjectLocation(suggestedName: string): Promise<string | null> {
  if (isTauri()) return invoke<string | null>('choose_project_location', { name: suggestedName });
  const name = window.prompt('Save project as', suggestedName)?.trim();
  return name ? `/Documents/${name}` : null;
}

/**
 * The project was never saved under a name: save it, discard it, or stay. The
 * browser fallback offers only discard or stay.
 */
export async function askToSaveUntitled(action: string): Promise<'save' | 'discard' | 'cancel'> {
  const text = `This project hasn't been saved yet. Save it before you ${action}?`;
  if (isTauri()) {
    const { message } = await import('@tauri-apps/plugin-dialog');
    const labels = { yes: 'Save…', no: "Don't Save", cancel: 'Cancel' };
    const result = await message(text, { title: 'Takes', kind: 'warning', buttons: labels });
    if (result === 'Yes' || result === labels.yes) return 'save';
    if (result === 'No' || result === labels.no) return 'discard';
    return 'cancel';
  }
  return window.confirm(`${text}\n\nOK discards it; Cancel goes back.`) ? 'discard' : 'cancel';
}

export async function showError(text: string): Promise<void> {
  if (isTauri()) {
    const { message } = await import('@tauri-apps/plugin-dialog');
    await message(text, { title: 'Takes', kind: 'error' });
    return;
  }
  window.alert(text);
}

function browserPick(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.takes,.fountain,.spmd,.txt,.fdx,text/plain';
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
