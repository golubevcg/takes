import { expect, test, type Page } from '@playwright/test';

/** Three short scenes. */
const SCRIPT = `INT. KITCHEN - NIGHT

Maya pours coffee. The kettle screams.

EXT. HARBOUR - DAWN

The boat waits. Fog over the water.

INT. BOAT - CONTINUOUS

Engines roar. Maya grips the rail.
`;

const fountain = (page: Page) => page.evaluate(() => window.__takes!.fountain());
const history = (page: Page) => page.getByRole('complementary', { name: 'History' });
const pill = (page: Page, name: string) => page.getByRole('button', { name: `Branch: ${name}` });

async function start(page: Page) {
  await page.goto('/?empty');
  await page.waitForFunction(() => window.__takes !== undefined);
  await page.evaluate((t) => window.__takes!.loadFountain(t), SCRIPT);
  await page.getByRole('button', { name: 'History', exact: true }).click();
}

/** Types `words` at the end of the script's element that starts with `prefix`. */
async function typeAfter(page: Page, prefix: string, words: string) {
  await page.evaluate((p) => {
    const els = [...document.querySelectorAll<HTMLElement>('.workspace .script-text > p.el')];
    window.__takes!.caretToElement(els.findIndex((el) => el.textContent?.startsWith(p)));
  }, prefix);
  await page.keyboard.type(words);
}

async function saveSnapshot(page: Page, name: string) {
  await page.getByRole('button', { name: 'Save snapshot…' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Save snapshot', exact: true }).click();
  await expect(history(page).getByText(name, { exact: true })).toBeVisible();
}

async function newBranch(page: Page, name: string) {
  await history(page).getByRole('button', { name: 'New branch…' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Start branch' }).click();
  await expect(pill(page, name)).toBeVisible();
}

async function switchTo(page: Page, from: string, to: string) {
  await pill(page, from).click();
  await page.getByRole('menuitemradio', { name: to }).click();
  await expect(pill(page, to)).toBeVisible();
}

/** main and alt-ending, each with edits of its own since they parted. */
async function twoBranches(page: Page) {
  await start(page);
  await saveSnapshot(page, 'First pass');
  await newBranch(page, 'alt-ending');
  await typeAfter(page, 'The boat waits', ' A gull cries.');
  await typeAfter(page, 'Engines roar', ' She smiles.');
  await saveSnapshot(page, 'Gull');
  await switchTo(page, 'alt-ending', 'main');
  await typeAfter(page, 'Engines roar', ' Rain.');
  await typeAfter(page, 'Maya pours', ' Steam.');
}

test.describe('branches', () => {
  test('starts a branch, and switching swaps the whole script', async ({ page }) => {
    await start(page);
    await saveSnapshot(page, 'First pass');
    // A branch needs a name of its own.
    await history(page).getByRole('button', { name: 'New branch…' }).click();
    await page.getByLabel('Name').fill('Main');
    await expect(page.getByRole('alert')).toHaveText(
      '“main” is the script itself. Choose another name.',
    );
    await expect(page.getByRole('button', { name: 'Start branch' })).toBeDisabled();
    await page.getByRole('button', { name: 'Cancel' }).click();

    await newBranch(page, 'alt-ending');
    await typeAfter(page, 'The boat waits', ' A gull cries.');
    expect(await fountain(page)).toContain('A gull cries.');

    await switchTo(page, 'alt-ending', 'main');
    expect(await fountain(page)).not.toContain('A gull cries.');
    const chips = history(page).getByRole('group', { name: 'Branches' });
    await expect(chips.getByRole('button', { name: 'main' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    // The branch's writing is on a lane of its own beside main's.
    await expect(history(page).locator('.history-item[data-lane="1"]')).toContainText('alt-ending');

    // A name already taken.
    await chips.getByRole('button', { name: 'New branch…' }).click();
    await page.getByLabel('Name').fill('alt-ending');
    await expect(page.getByRole('alert')).toHaveText(
      'There is already a branch called “alt-ending”.',
    );
    await page.keyboard.press('Escape');

    await switchTo(page, 'main', 'alt-ending');
    expect(await fountain(page)).toContain('A gull cries.');
  });

  test('the branch open is the one that opens next time', async ({ page }) => {
    await start(page);
    await newBranch(page, 'alt-ending');
    await typeAfter(page, 'The boat waits', ' A gull cries.');
    await page.waitForTimeout(1800);
    await page.goto('/');
    await page.waitForFunction(() => window.__takes !== undefined);
    await expect(pill(page, 'alt-ending')).toBeVisible();
    expect(await fountain(page)).toContain('A gull cries.');
  });

  test('compares with another branch and takes a scene from it', async ({ page }) => {
    await twoBranches(page);
    await history(page)
      .getByRole('group', { name: 'Branches' })
      .getByRole('button', {
        name: 'alt-ending',
      })
      .click();
    const bar = page.getByRole('toolbar', { name: 'Compare' });
    await expect(bar.locator('.compare-chip-text').first()).toHaveText('main · Now');
    await expect(bar).toContainText('only in alt-ending');
    await expect(bar.getByRole('button', { name: 'Switch to alt-ending' })).toBeVisible();
    await expect(bar.getByRole('button', { name: /Restore/ })).toHaveCount(0);

    // The harbour scene, as the branch has it.
    await page.getByRole('region', { name: 'Comparison' }).getByText('EXT. HARBOUR - DAWN').click();
    await bar.getByRole('button', { name: 'Take this scene into main' }).click();
    await expect(bar).toBeHidden();
    const text = await fountain(page);
    expect(text).toContain('A gull cries.');
    expect(text).toContain('Engines roar. Maya grips the rail. Rain.');
  });

  test('brings a branch in, scene by scene, and the merge can be undone', async ({ page }) => {
    await twoBranches(page);
    const before = await fountain(page);
    await pill(page, 'main').click();
    await page.getByRole('menuitem', { name: 'Bring alt-ending into main…' }).click();

    const merge = page.getByRole('region', { name: 'Bring alt-ending into main' });
    await expect(merge).toContainText('1 snapshot · 2 scenes differ · 1 merged automatically');
    const list = merge.getByRole('navigation', { name: 'Changed scenes' });
    await expect(list.getByRole('button')).toHaveCount(2);
    await expect(list.getByRole('button', { name: /Harbour/ })).toContainText('Auto · alt-ending');
    await expect(list.getByRole('button', { name: /Boat/ })).toContainText('Choose');
    // The first scene to decide is in view, with the focus.
    await expect(list.getByRole('button', { name: /Boat/ })).toBeFocused();
    // Nothing to write while bringing a branch in.
    await expect(page.getByRole('status')).toHaveText('Merging…');
    await expect(history(page)).toBeHidden();

    const finish = merge.getByRole('button', { name: /Finish merge/ });
    await expect(finish).toHaveText('Finish merge · 1 of 2 decided');
    await expect(finish).toBeDisabled();
    await expect(merge.getByRole('article', { name: 'main' })).toContainText('Rain.');
    await expect(merge.getByRole('article', { name: 'alt-ending' })).toContainText('She smiles.');
    await merge.getByRole('button', { name: 'Take alt-ending' }).click();
    await expect(list.getByRole('button', { name: /Boat/ })).toContainText('alt-ending');
    await expect(finish).toHaveText('Finish merge · 2 of 2 decided');
    await finish.click();
    await expect(merge).toBeHidden();

    const after = await fountain(page);
    expect(after).toContain('The boat waits. Fog over the water. A gull cries.');
    expect(after).toContain('Engines roar. Maya grips the rail. She smiles.');
    // Changed only here: kept.
    expect(after).toContain('The kettle screams. Steam.');
    await expect(
      history(page).getByText('Brought alt-ending into main', { exact: true }),
    ).toBeVisible();
    // The branch's snapshot came with it, and its lane has gone.
    await expect(history(page).getByText('Gull', { exact: true })).toBeVisible();
    await expect(history(page).locator('.history-item[data-lane]')).toHaveCount(0);

    await page.locator('.workspace .script-text').focus();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => fountain(page)).toBe(before);
  });

  test('combines a scene by hand', async ({ page }) => {
    await twoBranches(page);
    await pill(page, 'main').click();
    await page.getByRole('menuitem', { name: 'Bring alt-ending into main…' }).click();
    const merge = page.getByRole('region', { name: 'Bring alt-ending into main' });
    await merge.getByRole('button', { name: 'Combine by hand…' }).click();
    const editor = merge.getByRole('article', { name: 'Combined version' });
    await editor.getByText('Engines roar').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' She smiles anyway.');
    await merge.getByRole('button', { name: 'Use this version' }).click();
    await expect(
      merge.getByRole('navigation', { name: 'Changed scenes' }).getByRole('button', {
        name: /Boat/,
      }),
    ).toContainText('Combined');
    await merge.getByRole('button', { name: 'Finish merge · 2 of 2 decided' }).click();
    await expect(merge).toBeHidden();
    expect(await fountain(page)).toContain(
      'Engines roar. Maya grips the rail. Rain. She smiles anyway.',
    );
  });

  test('a branch with nothing new has nothing to bring in', async ({ page }) => {
    await start(page);
    await newBranch(page, 'alt-ending');
    await switchTo(page, 'alt-ending', 'main');
    await typeAfter(page, 'Maya pours', ' Steam.');
    await pill(page, 'main').click();
    await page.getByRole('menuitem', { name: 'Bring alt-ending into main…' }).click();
    const merge = page.getByRole('region', { name: 'Bring alt-ending into main' });
    await expect(merge).toContainText('main already has everything in alt-ending.');
    await merge.getByRole('button', { name: 'Close' }).click();
    await expect(merge).toBeHidden();
    await expect(page.getByRole('button', { name: 'Branch: main' })).toBeVisible();
  });
});

test.describe('managing branches', () => {
  const chips = (page: Page) => history(page).getByRole('group', { name: 'Branches' });
  const tree = (page: Page) => page.getByRole('tree');

  test('renames a branch, deletes it, and puts it back', async ({ page }) => {
    await start(page);
    await newBranch(page, 'alt-ending');
    await typeAfter(page, 'The boat waits', ' A gull cries.');

    await chips(page).getByRole('button', { name: 'alt-ending' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Rename…' }).click();
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('alt-ending');
    await page.getByRole('textbox', { name: 'Name' }).fill('main');
    await expect(page.getByRole('alert')).toContainText('script itself');
    await page.getByRole('textbox', { name: 'Name' }).fill('storm-ending');
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await expect(pill(page, 'storm-ending')).toBeVisible();
    await expect(chips(page).getByRole('button', { name: 'storm-ending' })).toBeVisible();

    // Deleting the branch open goes back to main first.
    await chips(page).getByRole('button', { name: 'storm-ending' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(pill(page, 'main')).toBeVisible();
    await expect(chips(page).getByRole('button', { name: 'storm-ending' })).toHaveCount(0);
    expect(await fountain(page)).not.toContain('A gull cries.');

    // It waits in the bin, with its writing.
    await page.getByRole('button', { name: 'Sidebar' }).click();
    const bin = tree(page).getByRole('treeitem', { name: /^Deleted/ });
    await expect(bin).toContainText('1');
    await bin.click();
    const deleted = tree(page).getByRole('treeitem', { name: /^storm-ending \(/ });
    await deleted.hover();
    await deleted.getByRole('button', { name: 'Put back' }).click();
    await expect(bin).toHaveCount(0);
    await expect(chips(page).getByRole('button', { name: 'storm-ending' })).toBeVisible();
    await switchTo(page, 'main', 'storm-ending');
    expect(await fountain(page)).toContain('A gull cries.');
  });

  test('numbers drafts across the episode’s branches', async ({ page }) => {
    await start(page);
    await page.getByRole('button', { name: 'Save snapshot…' }).click();
    await expect(page.getByLabel('Mark as Draft 1')).toBeVisible();
    await page.getByLabel('Name').fill('First');
    await page.getByLabel('Mark as Draft 1').check();
    await page.getByRole('button', { name: 'Save snapshot', exact: true }).click();
    await newBranch(page, 'alt-ending');
    await switchTo(page, 'alt-ending', 'main');
    await typeAfter(page, 'The boat waits', ' Gulls.');
    await page.getByRole('button', { name: 'Save snapshot…' }).click();
    await page.getByLabel('Name').fill('Second');
    await page.getByLabel('Mark as Draft 2').check();
    await page.getByRole('button', { name: 'Save snapshot', exact: true }).click();
    await expect(history(page).locator('.history-badge', { hasText: 'Draft 2' })).toBeVisible();

    // The branch has only Draft 1, but main took 2: its next is 3.
    await switchTo(page, 'main', 'alt-ending');
    await page.getByRole('button', { name: 'Save snapshot…' }).click();
    await expect(page.getByLabel('Mark as Draft 3')).toBeVisible();
  });
});

test.describe('combining snapshots', () => {
  test('a run of snapshots becomes one in the list, at the newest', async ({ page }) => {
    await start(page);
    await typeAfter(page, 'Maya pours', ' One.');
    await saveSnapshot(page, 'One');
    await typeAfter(page, 'Maya pours', ' Two.');
    await saveSnapshot(page, 'Two');
    await typeAfter(page, 'Maya pours', ' Three.');
    await saveSnapshot(page, 'Three');

    const panel = history(page);
    await panel.getByRole('button', { name: /^One/ }).click();
    await panel.getByRole('button', { name: /^Three/ }).click({ modifiers: ['Shift'] });
    const run = panel.getByRole('group', { name: 'Chosen points' });
    await expect(run).toContainText('3 chosen');
    await run.getByRole('button', { name: 'Combine into one' }).click();
    await expect(page.getByRole('heading', { name: 'Combine 3 points into one' })).toBeVisible();
    await expect(page.getByLabel('Name')).toHaveValue('Three');
    await page.getByLabel('Name').fill('Coffee pass');
    await page.getByRole('button', { name: 'Combine', exact: true }).click();

    await expect(panel.getByRole('button', { name: /^Coffee pass/ })).toContainText('3 combined');
    await expect(panel.getByText('One', { exact: true })).toHaveCount(0);
    await expect(panel.getByText('Two', { exact: true })).toHaveCount(0);
    // Every edit is still there.
    expect(await fountain(page)).toContain('The kettle screams. One. Two. Three.');
  });
});
