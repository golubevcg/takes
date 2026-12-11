import { expect, test, type Page } from '@playwright/test';

/** A short scene. */
const STORM = `EXT. OPEN SEA - NIGHT

The dinghy climbs a wave the size of a house.

Over the crest: the lifeboat, searchlight swinging.

DEV
(shouting)
Grab the line!

A wall of water. The dinghy goes over.
`;

const status = (page: Page) => page.getByRole('status');
/** Untitled projects on the browser's disk. */
const untitledProjects = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage).filter((k) => /\/untitled\/[^/]+\/takes\.json$/.test(k)),
  );
const fountain = (page: Page) => page.evaluate(() => window.__takes!.fountain());

async function start(page: Page, text = STORM) {
  await page.goto('/?empty');
  await page.waitForFunction(() => window.__takes !== undefined);
  await page.evaluate((t) => window.__takes!.loadFountain(t), text);
}

/** Puts the caret at the end of the element whose text starts with `prefix`. */
async function caretAfter(page: Page, prefix: string) {
  await page.evaluate((p) => {
    const hook = window.__takes!;
    const els = [...document.querySelectorAll<HTMLElement>('.script-text > p.el')];
    hook.caretToElement(els.findIndex((el) => el.textContent?.startsWith(p)));
  }, prefix);
}

async function saveSnapshot(page: Page, name: string, draft = false) {
  await page.getByRole('button', { name: 'Save snapshot…' }).click();
  await page.getByLabel('Name').fill(name);
  if (draft) await page.getByLabel(/Mark as Draft/).check();
  await page.getByRole('button', { name: 'Save snapshot', exact: true }).click();
}

test.describe('autosave', () => {
  test('keeps an untitled script and reopens it at the next launch', async ({ page }) => {
    await start(page);
    await caretAfter(page, 'A wall of water');
    await page.keyboard.type(' Silence.');
    // One untitled project: the blank one it started with went quietly.
    await expect.poll(() => untitledProjects(page)).toHaveLength(1);
    const before = await fountain(page);
    await page.waitForTimeout(1800);
    await page.goto('/');
    await page.waitForFunction(() => window.__takes !== undefined);
    expect(await fountain(page)).toBe(before);
    expect(before).toContain('The dinghy goes over. Silence.');
  });

  test('Save names the project folder and writes a Fountain copy of the script', async ({
    page,
  }) => {
    await start(page);
    page.once('dialog', (dialog) => void dialog.accept('Pilot'));
    await page.keyboard.press('ControlOrMeta+s');
    await expect(page.locator('.breadcrumb li')).toHaveText(['Pilot']);
    const files = await page.evaluate(() => ({
      manifest: localStorage.getItem('takes.disk:/Documents/Pilot/takes.json'),
      takes: localStorage.getItem('takes.disk:/Documents/Pilot/episodes/script.takes') !== null,
      fountain: localStorage.getItem('takes.disk:/Documents/Pilot/episodes/script.fountain'),
    }));
    expect(JSON.parse(files.manifest!)).toMatchObject({ kind: 'script', title: 'Pilot' });
    expect(files.takes).toBe(true);
    expect(files.fountain).toContain('Over the crest');
    expect(await untitledProjects(page)).toHaveLength(0);
  });

  test('the title bar names the script by its title page, then its file', async ({ page }) => {
    await start(page, `Title: Low Tide\nAuthor: A. Writer\n\n${STORM}`);
    const crumb = page.locator('.breadcrumb li');
    await expect(crumb).toHaveText(['Low Tide']);
    page.once('dialog', (dialog) => void dialog.accept('pilot-v2'));
    await page.keyboard.press('ControlOrMeta+s');
    await expect(crumb).toHaveAttribute('title', '/Documents/pilot-v2/episodes/script.takes');
    await expect(crumb).toHaveText(['Low Tide']);
  });
});

test.describe('history', () => {
  test.beforeEach(async ({ page }) => {
    await start(page);
    await page.getByRole('button', { name: 'History', exact: true }).click();
  });

  test('snapshots name versions, and the title bar tracks changes since the latest', async ({
    page,
  }) => {
    const panel = page.getByRole('complementary', { name: 'History' });
    await saveSnapshot(page, 'Storm ending', true);
    await expect(status(page)).toHaveText('Saved · Draft 1');
    await expect(panel.locator('.history-item', { hasText: 'Storm ending' })).toContainText(
      'Draft 1',
    );

    await caretAfter(page, 'Over the crest');
    await page.keyboard.type(' Dev at the bow.');
    await expect(status(page)).toHaveText('Changes since Draft 1');
    await expect(panel).toContainText('Changes since Draft 1');
    await expect(panel).toContainText('1 scene edited');

    // The keyboard shortcut opens the same dialog.
    await page.keyboard.press('ControlOrMeta+Alt+s');
    await page.getByLabel('Name').fill('Dev at the bow');
    await page.keyboard.press('Enter');
    await expect(status(page)).toHaveText('Saved');
    await expect(page.locator('.script-text')).toBeFocused();
    await expect(panel.locator('.history-item')).toHaveText([
      /No changes since “Dev at the bow”/,
      /Dev at the bow/,
      /Storm ending/,
    ]);
  });

  test('compares now with a snapshot, scene by scene', async ({ page }) => {
    await saveSnapshot(page, 'Storm ending');
    await caretAfter(page, 'Over the crest');
    await page.keyboard.press('Enter');
    await page.keyboard.type('No lifeboat. Just the dark.');
    await page.getByRole('button', { name: /^Storm ending/ }).click();

    const bar = page.getByRole('toolbar', { name: 'Compare' });
    await expect(bar).toContainText('only in Storm ending');
    await expect(bar).toContainText('only in now');
    const sheet = page.locator('.compare-sheet');
    await expect(sheet).toHaveCount(1);
    await expect(sheet.locator('.diff-onlyA .diff-line')).toHaveText([
      'No lifeboat. Just the dark.',
    ]);
    await expect(sheet.locator('.diff-onlyB')).toHaveCount(0);
    await expect(sheet.locator('.diff-same .diff-line').first()).toHaveText(
      'EXT. OPEN SEA - NIGHT',
    );
    await expect(sheet.locator('.diff-marker')).toHaveText(['−']);

    // Escape goes back to writing, with nothing changed.
    await page.keyboard.press('Escape');
    await expect(bar).toBeHidden();
    await expect(page.getByRole('main', { name: 'Script' })).toBeVisible();
  });

  test('restores a version as a change that can be undone', async ({ page }) => {
    await saveSnapshot(page, 'Storm ending');
    const original = await fountain(page);
    await caretAfter(page, 'Grab the line!');
    await page.keyboard.type(' Now!');
    const edited = await fountain(page);

    await page.getByRole('button', { name: /^Storm ending/ }).click();
    await page.getByRole('button', { name: 'Restore this version' }).click();
    await expect(page.getByRole('toolbar', { name: 'Compare' })).toBeHidden();
    expect(await fountain(page)).toBe(original);
    await expect(status(page)).toHaveText('Saved');

    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => fountain(page)).toBe(edited);
  });

  test('restores one scene and leaves the others', async ({ page }) => {
    await page.evaluate(
      (t) => window.__takes!.loadFountain(t),
      `${STORM}\nINT. HARBOUR OFFICE - NIGHT\n\nThe radio crackles.\n`,
    );
    await saveSnapshot(page, 'Two scenes');
    await caretAfter(page, 'The dinghy climbs');
    await page.keyboard.type(' Again.');
    await caretAfter(page, 'The radio crackles');
    await page.keyboard.type(' Nobody answers.');

    await page.getByRole('button', { name: /^Two scenes/ }).click();
    await expect(page.locator('.compare-sheet')).toHaveCount(2);
    await page.locator('.compare-sheet').nth(1).click();
    await page.getByRole('button', { name: 'Restore this scene' }).click();
    const text = await fountain(page);
    expect(text).toContain('a house. Again.');
    expect(text).toContain('The radio crackles.\n');
    expect(text).not.toContain('Nobody answers');
  });
});
