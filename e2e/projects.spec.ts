import { expect, test, type Page } from '@playwright/test';

const crumbs = (page: Page) => page.locator('.breadcrumb li');
const tree = (page: Page) => page.getByRole('tree', { name: 'Project' });
const row = (page: Page, name: string | RegExp) =>
  tree(page).getByRole('treeitem', {
    name: typeof name === 'string' ? new RegExp(`^${name}`) : name,
  });
const fountain = (page: Page) => page.evaluate(() => window.__takes!.fountain());
const script = (page: Page) => page.locator('.script-text');
const note = (page: Page) => page.locator('.note-text');

async function fresh(page: Page) {
  await page.goto('/?empty');
  await page.waitForFunction(() => window.__takes !== undefined);
  await expect(script(page)).toBeFocused();
}

async function newSeries(page: Page) {
  await fresh(page);
  await page.keyboard.press('ControlOrMeta+o');
  await page.getByRole('button', { name: 'New series' }).click();
  await expect(crumbs(page)).toHaveText(['Untitled series', 'Season 1', '101 · Pilot']);
}

async function addFromMenu(page: Page, item: string, name: string) {
  await page.getByRole('button', { name: 'Add to project' }).click();
  await page.getByRole('menuitem', { name: item }).click();
  const input = tree(page).getByRole('textbox', { name: 'Name' });
  await expect(input).toBeFocused();
  await input.fill(name);
  await page.keyboard.press('Enter');
}

test.describe('start screen', () => {
  test('opens with Cmd/Ctrl+O, and Escape goes back to the script', async ({ page }) => {
    await fresh(page);
    await page.keyboard.type('INT. BOATHOUSE - NIGHT');
    await page.keyboard.press('ControlOrMeta+o');
    const start = page.getByRole('main', { name: 'Takes' });
    await expect(start).toBeVisible();
    await expect(start).toContainText('Projects you open or save appear here.');
    await expect(page.getByRole('button', { name: 'New script' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(start).toBeHidden();
    await expect(script(page)).toBeFocused();
    expect(await fountain(page)).toContain('INT. BOATHOUSE - NIGHT');
  });

  test('saving names the project and puts it on the recent list', async ({ page }) => {
    await fresh(page);
    await page.keyboard.type('INT. BOATHOUSE - NIGHT');
    page.once('dialog', (dialog) => void dialog.accept('Harbour'));
    await page.keyboard.press('ControlOrMeta+s');
    await expect(crumbs(page)).toHaveText(['Harbour']);

    // A new script; the saved one waits on the recent list.
    await page.keyboard.press('ControlOrMeta+n');
    await expect.poll(() => fountain(page)).not.toContain('BOATHOUSE');
    await page.keyboard.press('ControlOrMeta+o');
    const recent = page.getByRole('button', { name: /^Harbour/ });
    await expect(recent).toContainText('/Documents/Harbour');
    await recent.click();
    await expect(crumbs(page)).toHaveText(['Harbour']);
    await expect.poll(() => fountain(page)).toContain('INT. BOATHOUSE - NIGHT');
  });

  test('asks before leaving an untitled project with writing in it', async ({ page }) => {
    await fresh(page);
    await page.keyboard.type('INT. BOATHOUSE - NIGHT');
    page.once('dialog', (dialog) => {
      expect(dialog.message()).toContain("This project hasn't been saved yet.");
      void dialog.dismiss();
    });
    await page.keyboard.press('ControlOrMeta+n');
    await expect.poll(() => fountain(page)).toContain('BOATHOUSE');
    page.once('dialog', (dialog) => void dialog.accept());
    await page.keyboard.press('ControlOrMeta+n');
    await expect.poll(() => fountain(page)).not.toContain('BOATHOUSE');
  });
});

test.describe('series', () => {
  test('has seasons, episodes and notes, and each keeps its own text', async ({ page }) => {
    await newSeries(page);
    await expect(tree(page).getByRole('treeitem')).toHaveText([
      'Untitled series',
      'Season 1',
      /^101 · Pilot/,
      'Series bible',
      'Characters',
      'Locations',
      'Research',
    ]);
    await page.keyboard.type('INT. BOATHOUSE - NIGHT');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.type('maya');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Where is he?');

    // A second episode, named as it is added; the writer goes on in its script, whose
    // file is named after it.
    await addFromMenu(page, 'New episode', 'Undertow');
    await expect(crumbs(page)).toHaveText(['Untitled series', 'Season 1', '102 · Undertow']);
    await expect(script(page)).toBeFocused();
    const episodeFiles = await page.evaluate(() =>
      Object.keys(localStorage).filter((k) => /\/episodes\/[^/]+\.takes$/.test(k)),
    );
    expect(episodeFiles.map((k) => k.slice(k.lastIndexOf('/') + 1)).sort()).toEqual([
      '101-pilot.takes',
      '102-undertow.takes',
    ]);
    await page.keyboard.type('EXT. HARBOUR - DAY');
    await expect(row(page, '102 · Undertow')).toHaveAttribute('aria-selected', 'true');

    await row(page, '101 · Pilot').click();
    await expect(crumbs(page)).toHaveText(['Untitled series', 'Season 1', '101 · Pilot']);
    await expect.poll(() => fountain(page)).toContain('Where is he?');
    expect(await fountain(page)).not.toContain('HARBOUR');
    await expect(row(page, '102 · Undertow')).toContainText('1 p');

    // Characters counts the names used across the episodes.
    await row(page, 'Characters').click();
    await expect(row(page, 'Characters')).toContainText('1');
    await expect(note(page)).toBeFocused();
    await page.keyboard.type('- Maya');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.type('harbour pilot');
    await expect(note(page).locator('.note-bullet')).toHaveText(['Maya', 'harbour pilot']);
    await expect(note(page).locator('.note-bullet').nth(1)).toHaveAttribute('data-indent', '1');
    await expect(crumbs(page)).toHaveText(['Untitled series', 'Characters']);

    // The last document open reopens with the project.
    await page.waitForTimeout(1800);
    await page.goto('/');
    await expect(note(page).locator('.note-bullet')).toHaveText(['Maya', 'harbour pilot']);
    await expect(crumbs(page)).toHaveText(['Untitled series', 'Characters']);
  });

  test('a single script becomes a series when it gets a second episode', async ({ page }) => {
    await fresh(page);
    await page.getByRole('button', { name: 'Sidebar' }).click();
    await expect(tree(page).getByRole('treeitem')).toHaveText([
      /^Untitled/,
      'Characters',
      'Locations',
      'Research',
    ]);
    await addFromMenu(page, 'New episode', 'Second');
    await expect(crumbs(page)).toHaveText(['Untitled', 'Season 1', '102 · Second']);
    await expect(tree(page).getByRole('treeitem')).toHaveText([
      'Untitled',
      'Season 1',
      /^101 · Untitled/,
      /^102 · Second/,
      'Series bible',
      'Characters',
      'Locations',
      'Research',
    ]);
  });

  test('deleted items wait in the bin and can be put back', async ({ page }) => {
    await newSeries(page);
    await row(page, 'Research').focus();
    await page.keyboard.press('Delete');
    await expect(row(page, 'Research')).toHaveCount(0);
    const bin = row(page, 'Deleted');
    await expect(bin).toContainText('1');
    await bin.click();
    await row(page, 'Research').hover();
    await row(page, 'Research').getByRole('button', { name: 'Put back' }).click();
    await expect(bin).toHaveCount(0);
    await expect(row(page, 'Research')).toHaveCount(1);

    // Deleting the open episode opens another document.
    await row(page, '101 · Pilot').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(crumbs(page)).toHaveText(['Untitled series', 'Series bible']);
  });

  test('renames with F2, and an episode number with its title', async ({ page }) => {
    await newSeries(page);
    await row(page, '101 · Pilot').focus();
    await page.keyboard.press('F2');
    const input = tree(page).getByRole('textbox', { name: 'Name' });
    await expect(input).toHaveValue('101 · Pilot');
    await input.fill('100 · Cold Open');
    await page.keyboard.press('Enter');
    await expect(crumbs(page)).toHaveText(['Untitled series', 'Season 1', '100 · Cold Open']);
    await expect(row(page, '100 · Cold Open')).toBeFocused();
  });

  test('items move by dragging, or with Alt+arrows', async ({ page }) => {
    await newSeries(page);
    await addFromMenu(page, 'New folder', 'Ideas');
    await expect(row(page, 'Ideas')).toBeVisible();

    // Alt+Up and Alt+Down move past a neighbour.
    await row(page, 'Research').focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(row(page, 'Research')).toBeFocused();
    await expect(tree(page).getByRole('treeitem')).toHaveText([
      'Untitled series',
      'Season 1',
      /^101 · Pilot/,
      'Series bible',
      'Characters',
      'Research',
      'Locations',
      'Ideas',
    ]);

    // Drag the pilot onto the middle of the folder: into it. The breadcrumb follows.
    const ideas = (await row(page, 'Ideas').boundingBox())!;
    const pilot = (await row(page, '101 · Pilot').boundingBox())!;
    await page.mouse.move(pilot.x + 40, pilot.y + pilot.height / 2);
    await page.mouse.down();
    await page.mouse.move(pilot.x + 40, pilot.y + pilot.height / 2 + 10, { steps: 2 });
    await page.mouse.move(ideas.x + 40, ideas.y + ideas.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(crumbs(page)).toHaveText(['Untitled series', 'Ideas', '101 · Pilot']);
    await expect(row(page, '101 · Pilot')).toHaveAttribute('aria-level', '3');

    // Alt+Left takes it out of the folder again; seasons stay at the top.
    await row(page, '101 · Pilot').focus();
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(row(page, '101 · Pilot')).toHaveAttribute('aria-level', '2');
    await expect(crumbs(page)).toHaveText(['Untitled series', '101 · Pilot']);
    await row(page, 'Season 1').focus();
    await page.keyboard.press('Alt+ArrowRight');
    await expect(row(page, 'Season 1')).toHaveAttribute('aria-level', '2');
  });
});

test.describe('notes', () => {
  test('lists, headings and styles from the keyboard', async ({ page }) => {
    await newSeries(page);
    await row(page, 'Series bible').click();
    await expect(note(page)).toBeFocused();
    await page.keyboard.type('# Low Tide');
    await page.keyboard.press('Enter');
    await page.keyboard.type('A harbour town. ');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.type('Nobody leaves.');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.press('Enter');
    await page.keyboard.type('1. Pilot');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Undertow');
    const text = note(page);
    await expect(text.locator('h1')).toHaveText('Low Tide');
    await expect(text.locator('strong')).toHaveText('Nobody leaves.');
    await expect(text.locator('.note-numbered')).toHaveText(['Pilot', 'Undertow']);
    await expect(text.locator('.note-numbered').nth(0)).toHaveAttribute('data-number', '1.');
    await expect(text.locator('.note-numbered').nth(1)).toHaveAttribute('data-number', '2.');
    await expect(page.getByRole('button', { name: 'Numbered list' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Enter on an empty item leaves the list.
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('The end.');
    await expect(text.locator('p.note-paragraph').last()).toHaveText('The end.');
  });

  test('snapshots and earlier versions, as for scripts', async ({ page }) => {
    await newSeries(page);
    await row(page, 'Locations').click();
    await page.keyboard.type('The harbour wall.');
    await page.keyboard.press('ControlOrMeta+Alt+s');
    await page.getByLabel('Name').fill('First places');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toHaveText('Saved');
    // The note takes focus back a frame after the dialog closes.
    await expect(note(page)).toBeFocused();
    await page.keyboard.type(' The pub.');
    await expect(page.getByRole('status')).toHaveText('Changes since “First places”');

    await page.getByRole('button', { name: 'History', exact: true }).click();
    await page.getByRole('button', { name: /^First places/ }).click();
    const bar = page.getByRole('toolbar', { name: 'Earlier version' });
    await expect(bar).toBeVisible();
    await expect(page.locator('.note-static')).toHaveText('The harbour wall.');
    await bar.getByRole('button', { name: 'Restore this version' }).click();
    await expect(bar).toBeHidden();
    await expect(note(page)).toHaveText('The harbour wall.');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(note(page)).toHaveText('The harbour wall. The pub.');
  });
});

const THREE_SCENES = `EXT. HARBOUR WALL - NIGHT

Rain.

INT. OFFICE - CONTINUOUS

A kettle.

EXT. COAST ROAD - DAWN

Gulls.
`;

test.describe('scene navigator', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?empty');
    await page.waitForFunction(() => window.__takes !== undefined);
    await page.evaluate((t) => window.__takes!.loadFountain(t), THREE_SCENES);
    await page.getByRole('button', { name: 'Sidebar' }).click();
  });

  const scenes = (page: Page) => page.getByRole('list', { name: 'Scenes' }).getByRole('button');
  const headings = async (page: Page) =>
    (await fountain(page)).split('\n').filter((line) => /^(INT|EXT)\./.test(line));

  test('lists the scenes and jumps to one', async ({ page }) => {
    await expect(scenes(page)).toHaveText([
      /1\s*EXT\. HARBOUR WALL - NIGHT/,
      /2\s*INT\. OFFICE - CONTINUOUS/,
      /3\s*EXT\. COAST ROAD - DAWN/,
    ]);
    await scenes(page).nth(2).click();
    await expect(page.locator('.statusbar-scene')).toHaveText('Scene 3 · EXT. COAST ROAD - DAWN');
    await expect(script(page)).toBeFocused();
    await expect(scenes(page).nth(2)).toHaveAttribute('aria-current', 'location');
    // The toolbar's Scene navigator button hides and shows the list.
    const toggle = page.getByRole('button', { name: 'Scene navigator' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(page.getByRole('list', { name: 'Scenes' })).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  });

  test('moves a scene with Alt+arrows, as one step to undo', async ({ page }) => {
    await scenes(page).nth(2).focus();
    await page.keyboard.press('Alt+ArrowUp');
    expect(await headings(page)).toEqual([
      'EXT. HARBOUR WALL - NIGHT',
      'EXT. COAST ROAD - DAWN',
      'INT. OFFICE - CONTINUOUS',
    ]);
    await expect(scenes(page).nth(1)).toBeFocused();
    await page.keyboard.press('Alt+ArrowUp');
    expect((await headings(page))[0]).toBe('EXT. COAST ROAD - DAWN');
    // The row takes focus a frame after the move: not while the script has it.
    await expect(scenes(page).nth(0)).toBeFocused();
    await script(page).focus();
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(() => headings(page))
      .toEqual(['EXT. HARBOUR WALL - NIGHT', 'EXT. COAST ROAD - DAWN', 'INT. OFFICE - CONTINUOUS']);
  });

  test('undo in the list takes a move back, and redo makes it again', async ({ page }) => {
    const start = [
      'EXT. HARBOUR WALL - NIGHT',
      'INT. OFFICE - CONTINUOUS',
      'EXT. COAST ROAD - DAWN',
    ];
    const moved = [
      'INT. OFFICE - CONTINUOUS',
      'EXT. COAST ROAD - DAWN',
      'EXT. HARBOUR WALL - NIGHT',
    ];
    const first = (await scenes(page).nth(0).boundingBox())!;
    const last = (await scenes(page).nth(2).boundingBox())!;
    // A quick drag, let go at once: the scene lands where the pointer was.
    await page.mouse.move(first.x + 40, first.y + first.height / 2);
    await page.mouse.down();
    await page.mouse.move(last.x + 40, last.y + last.height - 2, { steps: 10 });
    await page.mouse.up();
    await expect.poll(() => headings(page)).toEqual(moved);
    await expect(scenes(page).nth(2)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => headings(page)).toEqual(start);
    await expect(scenes(page).nth(0)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(() => headings(page)).toEqual(moved);
  });

  test('moves a scene by dragging it', async ({ page }) => {
    const first = (await scenes(page).nth(0).boundingBox())!;
    const last = (await scenes(page).nth(2).boundingBox())!;
    await page.mouse.move(first.x + 40, first.y + first.height / 2);
    await page.mouse.down();
    await page.mouse.move(first.x + 40, first.y + first.height, { steps: 4 });
    await page.mouse.move(last.x + 40, last.y + last.height - 2, { steps: 8 });
    await expect(scenes(page).nth(2)).toHaveCSS('position', 'relative');
    await page.mouse.up();
    await expect
      .poll(() => headings(page))
      .toEqual(['INT. OFFICE - CONTINUOUS', 'EXT. COAST ROAD - DAWN', 'EXT. HARBOUR WALL - NIGHT']);
  });
});
