import { readFileSync } from 'node:fs';
import { expect, test, type Download, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';

const tree = (page: Page) => page.getByRole('tree', { name: 'Project' });

/** The file's name. WebKit on Linux writes spaces as underscores. */
const fileName = (download: Download) => download.suggestedFilename().replaceAll('_', ' ');

async function saved(download: Download): Promise<Buffer> {
  const path = await download.path();
  return readFileSync(path);
}

test.describe('export', () => {
  test('Cmd/Ctrl+P makes a PDF of the script, page for page', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => window.__takes !== undefined);
    await expect(page.locator('.script-text')).toBeFocused();
    const pageCount = await page.evaluate(() => window.__takes!.pageCount());

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.keyboard.press('ControlOrMeta+p'),
    ]);
    expect(fileName(download)).toBe('Low Tide.pdf');
    const bytes = await saved(download);
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const pdf = await PDFDocument.load(bytes);
    // The sample has a title page, printed first.
    expect(pdf.getPageCount()).toBe(pageCount + 1);
    expect(pdf.getTitle()).toBe('Low Tide');
  });

  test('an episode exports as Fountain from its menu in the sidebar', async ({ page }) => {
    await page.goto('/?empty');
    await page.waitForFunction(() => window.__takes !== undefined);
    await page.keyboard.press('ControlOrMeta+o');
    await page.getByRole('button', { name: 'New series' }).click();
    // A new series shows the sidebar.
    await expect(tree(page)).toBeVisible();
    await tree(page)
      .getByRole('treeitem', { name: /^101 · Pilot/ })
      .click({ button: 'right' });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'Export as Fountain…' }).click(),
    ]);
    expect(fileName(download)).toBe('101 · Pilot.fountain');
    expect((await saved(download)).toString('utf8')).not.toContain('%PDF');
  });

  test('a script goes out to Final Draft and comes back in', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => window.__takes !== undefined);
    const printed = () =>
      page.evaluate(() => ({
        types: window.__takes!.boxes().map((box) => box.type),
        pages: window.__takes!.pageCount(),
      }));
    const before = await printed();
    await page.keyboard.press('ControlOrMeta+Backslash');
    await tree(page).getByRole('treeitem').first().click({ button: 'right' });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'Export as Final Draft…' }).click(),
    ]);
    expect(fileName(download)).toBe('Low Tide.fdx');
    const fdx = await saved(download);
    expect(fdx.toString('utf8')).toContain('<FinalDraft DocumentType="Script"');

    // Import it from the start screen, as a new project.
    await page.keyboard.press('ControlOrMeta+o');
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: /Import script/ }).click(),
    ]);
    // The sample was never saved: leave it without saving.
    page.once('dialog', (dialog) => void dialog.accept());
    await chooser.setFiles({ name: 'Low Tide.fdx', mimeType: 'application/xml', buffer: fdx });
    await expect(page.locator('.script-text')).toContainText('EXT. HARBOUR WALL - NIGHT');
    // The same printed script, page for page (notes and sections stay behind).
    expect(await printed()).toEqual(before);
  });
});
