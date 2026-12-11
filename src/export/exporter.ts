/**
 * Exporting a script: builds the file, asks where to save it, and writes it. In the app the
 * Save dialog runs on the Rust side, which then lets the page write the chosen file; in a
 * browser (development, the UI tests) the file is downloaded.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Disk } from '../files/disk';
import { writeFdx } from '../screenplay/fdx/write';
import { writeFountain } from '../screenplay/fountain/write';
import type { ScriptDocument, ScriptSettings } from '../screenplay/model';
import courierBoldItalic from '../fonts/CourierPrime-BoldItalic.ttf?url';
import courierBold from '../fonts/CourierPrime-Bold.ttf?url';
import courierItalic from '../fonts/CourierPrime-Italic.ttf?url';
import courierRegular from '../fonts/CourierPrime-Regular.ttf?url';
import cyrillicBoldItalic from '../fonts/CourierPrimeCyrillic-BoldItalic.ttf?url';
import cyrillicBold from '../fonts/CourierPrimeCyrillic-Bold.ttf?url';
import cyrillicItalic from '../fonts/CourierPrimeCyrillic-Italic.ttf?url';
import cyrillicRegular from '../fonts/CourierPrimeCyrillic-Regular.ttf?url';
import cousineBoldItalic from '../fonts/Cousine-BoldItalic.ttf?url';
import cousineBold from '../fonts/Cousine-Bold.ttf?url';
import cousineItalic from '../fonts/Cousine-Italic.ttf?url';
import cousineRegular from '../fonts/Cousine-Regular.ttf?url';
import { lacksCharacters, pdfPages, writePdf, type PdfFonts, type PdfPage } from './pdf';

export type ExportFormat = 'pdf' | 'fountain' | 'fdx';

const MIME: Record<ExportFormat, string> = {
  pdf: 'application/pdf',
  fountain: 'text/plain',
  fdx: 'application/xml',
};

/** The script's font, then the ones for characters it lacks (as --font-script in tokens.css). */
const FAMILIES: ReadonlyArray<[name: string, ...urls: string[]]> = [
  ['CourierPrime', courierRegular, courierBold, courierItalic, courierBoldItalic],
  ['CourierPrimeCyrillic', cyrillicRegular, cyrillicBold, cyrillicItalic, cyrillicBoldItalic],
  ['Cousine', cousineRegular, cousineBold, cousineItalic, cousineBoldItalic],
];

const loaded = new Map<string, Promise<PdfFonts>>();

/** A font in its four styles, from the app's own files (fetched once). */
function loadFamily([name, ...urls]: (typeof FAMILIES)[number]): Promise<PdfFonts> {
  let family = loaded.get(name);
  if (!family) {
    family = Promise.all(
      urls.map(async (url) => {
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`Couldn't load the font for the PDF (${response.status}).`);
        }
        return new Uint8Array(await response.arrayBuffer());
      }),
    ).then(([regular, bold, italic, boldItalic]) => ({
      name,
      regular: regular!,
      bold: bold!,
      italic: italic!,
      boldItalic: boldItalic!,
    }));
    loaded.set(name, family);
    family.catch(() => loaded.delete(name));
  }
  return family;
}

/** The fonts these pages need: the fallbacks only when there are characters for them. */
async function loadFonts(pages: readonly PdfPage[]): Promise<[PdfFonts, ...PdfFonts[]]> {
  const fonts: [PdfFonts, ...PdfFonts[]] = [await loadFamily(FAMILIES[0]!)];
  for (const family of FAMILIES.slice(1)) {
    if (!lacksCharacters(pages, fonts)) break;
    fonts.push(await loadFamily(family));
  }
  return fonts;
}

/** The file's contents. */
export async function exportContents(
  format: ExportFormat,
  doc: ScriptDocument,
  settings: ScriptSettings,
  title: string,
): Promise<Uint8Array | string> {
  if (format === 'fountain') return writeFountain(doc);
  if (format === 'fdx') return writeFdx(doc);
  const author = doc.titlePage.find((f) => /^authors?$/i.test(f.key.trim()))?.lines.join(', ');
  const pages = pdfPages(doc, { settings, titlePage: true, sceneNumbers: settings.sceneNumbers });
  return writePdf(pages, await loadFonts(pages), { title, author });
}

/** A file name from a title: no characters a file system refuses. */
export function fileSafe(title: string): string {
  const safe = [...title].map((c) => (c < ' ' || '\\/:*?"<>|'.includes(c) ? '-' : c)).join('');
  return safe.trim() || 'Untitled';
}

/**
 * Asks where to save the script in this format and writes it there. Resolves with the file's
 * path (in a browser, its name), or null when the writer cancels.
 */
export async function exportScript(
  disk: Disk,
  format: ExportFormat,
  doc: ScriptDocument,
  settings: ScriptSettings,
  title: string,
): Promise<string | null> {
  const name = fileSafe(title);
  if (isTauri()) {
    const path = await invoke<string | null>('choose_export_file', { name, format });
    if (!path) return null;
    const contents = await exportContents(format, doc, settings, title);
    if (typeof contents === 'string') await disk.writeText(path, contents);
    else await disk.writeBytes(path, contents);
    return path;
  }
  const contents = await exportContents(format, doc, settings, title);
  const blob = new Blob([contents as BlobPart], { type: MIME[format] });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${name}.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return link.download;
}
