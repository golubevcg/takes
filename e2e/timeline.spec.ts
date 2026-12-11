import { expect, test, type Locator, type Page } from '@playwright/test';

/** Two acts, three scenes; the first scene has a summary (a synopsis). */
const SCRIPT = `# Act One

EXT. HARBOUR WALL - NIGHT

= Maya lands in the rain.

Rain hammers the wall.

INT. OFFICE - DAY

Dev drinks tea.

# Act Two

EXT. COAST ROAD - DAWN

Gulls.
`;

const fountain = (page: Page) => page.evaluate(() => window.__takes!.fountain());
/** Acts, scene headings, summaries and cards, in script order. */
const outline = async (page: Page) =>
  (await fountain(page)).split('\n').filter((l) => /^(# |INT\.|EXT\.|= |\[\[Card)/.test(l));

const timeline = (page: Page) => page.locator('.timeline');
const details = (page: Page) => page.locator('.timeline-details');
const block = (page: Page, name: string) =>
  timeline(page).getByRole('button', { name: new RegExp(`^${name}`) });
const row = (page: Page, name: string) => timeline(page).getByRole('group', { name });
const script = (page: Page) => page.locator('.script-text');

async function open(page: Page) {
  await page.goto('/?empty');
  await page.waitForFunction(() => window.__takes !== undefined);
  await page.evaluate((t) => window.__takes!.loadFountain(t), SCRIPT);
  await page.getByRole('button', { name: 'Timeline' }).click();
  await expect(timeline(page)).toBeVisible();
}

/** Drags with the pointer, as the webviews do (no HTML drag and drop). */
async function drag(page: Page, from: Locator, to: { x: number; y: number }) {
  const box = (await from.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 8, box.y + box.height / 2 + 2, { steps: 2 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

async function leftEdgeOf(target: Locator) {
  const box = (await target.boundingBox())!;
  return { x: box.x + 3, y: box.y + box.height / 2 };
}

async function addStoryline(page: Page, name: string) {
  await timeline(page).getByRole('button', { name: '+ Storyline' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
  await dialog.getByRole('button', { name: 'Add storyline' }).click();
  await expect(dialog).toBeHidden();
}

test.describe('story timeline', () => {
  test('shows the scenes as blocks under their acts, by page or by scene', async ({ page }) => {
    await open(page);
    await expect(timeline(page).getByRole('button', { name: /^Act: / })).toHaveText([
      'Act One',
      'Act Two',
    ]);
    await expect(block(page, 'Scene 1: Harbour wall')).toBeVisible();
    await expect(block(page, 'Scene 3: Coast road')).toBeVisible();

    await block(page, 'Scene 1').click();
    await expect(details(page)).toContainText('Scene 1 · No storyline');
    await expect(details(page)).toContainText('EXT. HARBOUR WALL - NIGHT');
    await expect(details(page)).toContainText('Maya lands in the rain.');
    await expect(details(page)).toContainText('Page 1');

    // By scene: equal cards with a title and the summary.
    await timeline(page).getByRole('button', { name: 'By scene' }).click();
    await expect(block(page, 'Scene 1')).toContainText('SC 1Harbour wallMaya lands in the rain.');

    // Go to scene: the caret goes to the heading; the timeline stays open.
    await details(page).getByRole('button', { name: 'Go to scene' }).click();
    await expect(script(page)).toBeFocused();
    await expect(page.locator('.statusbar')).toContainText('Scene 1');

    await timeline(page).getByRole('button', { name: 'Close timeline' }).click();
    await expect(timeline(page)).toBeHidden();
    await expect(script(page)).toBeFocused();
  });

  test('dragging a block moves the scene in the script; undo puts it back', async ({ page }) => {
    await open(page);
    const before = await outline(page);
    // Coast road onto the start of Act One.
    await drag(page, block(page, 'Scene 3'), await leftEdgeOf(block(page, 'Scene 1')));
    await expect
      .poll(() => outline(page))
      .toEqual([
        '# Act One',
        'EXT. COAST ROAD - DAWN',
        'EXT. HARBOUR WALL - NIGHT',
        '= Maya lands in the rain.',
        'INT. OFFICE - DAY',
        '# Act Two',
      ]);
    // The moved block keeps focus, so the script's undo works from here.
    await expect(block(page, 'Scene 1: Coast road')).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => outline(page)).toEqual(before);
  });

  test('moves scenes with the keyboard, past act breaks', async ({ page }) => {
    await open(page);
    await block(page, 'Scene 1').focus();
    await page.keyboard.press('ArrowRight');
    await expect(block(page, 'Scene 2')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Alt+ArrowRight');
    await page.keyboard.press('Alt+ArrowRight');
    await expect
      .poll(() => outline(page))
      .toEqual([
        '# Act One',
        'INT. OFFICE - DAY',
        '# Act Two',
        'EXT. HARBOUR WALL - NIGHT',
        '= Maya lands in the rain.',
        'EXT. COAST ROAD - DAWN',
      ]);
    await expect(block(page, 'Scene 2: Harbour wall')).toBeFocused();
    // Undo from the macOS menu bar, which has the keys there (src/app/menu.ts), does the same.
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('takes-menu', { detail: 'undo' }));
    });
    await expect
      .poll(() => outline(page))
      .toEqual([
        '# Act One',
        'INT. OFFICE - DAY',
        'EXT. HARBOUR WALL - NIGHT',
        '= Maya lands in the rain.',
        '# Act Two',
        'EXT. COAST ROAD - DAWN',
      ]);
    await expect(block(page, 'Scene 2: Harbour wall')).toBeFocused();
  });

  test('storylines: rows, colours in the scene navigator, edit and delete', async ({ page }) => {
    await open(page);
    await addStoryline(page, 'Maya');
    await addStoryline(page, 'Dev');
    await expect(
      timeline(page).getByRole('list', { name: 'Storylines' }).getByRole('listitem'),
    ).toHaveText(['A · Maya', 'B · Dev']);

    // Alt+Up: from no storyline into Dev's row, then Maya's.
    await block(page, 'Scene 1').focus();
    await page.keyboard.press('Alt+ArrowUp');
    await page.keyboard.press('Alt+ArrowUp');
    await expect(row(page, 'A · Maya').getByRole('button', { name: /^Scene 1/ })).toBeFocused();
    // Dragging into a row changes the storyline, not the order.
    const office = block(page, 'Scene 2');
    const devRow = row(page, 'B · Dev').locator('.timeline-lanes');
    const officeBox = (await office.boundingBox())!;
    const devBox = (await devRow.boundingBox())!;
    await drag(page, office, { x: officeBox.x + 6, y: devBox.y + devBox.height / 2 });
    await expect(row(page, 'B · Dev').getByRole('button', { name: /^Scene 2/ })).toBeVisible();
    expect((await outline(page)).filter((l) => !l.startsWith('#'))[2]).toBe('INT. OFFICE - DAY');

    // The navigator shows each scene's storyline colour.
    await page.getByRole('button', { name: 'Scene navigator' }).click();
    const colours = page.locator('.scene-list .scene-colour');
    await expect(colours.nth(0)).toHaveClass(/sl-blue/);
    await expect(colours.nth(1)).toHaveClass(/sl-orange/);
    await expect(colours.nth(2)).toHaveClass(/sl-none/);

    // Edit a storyline from its row name.
    await row(page, 'A · Maya').getByRole('button', { name: 'A · Maya', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Maya Kerr');
    await dialog.getByRole('radio', { name: 'Teal' }).check();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(
      timeline(page).getByRole('list', { name: 'Storylines' }).getByRole('listitem'),
    ).toHaveText(['A · Maya Kerr', 'B · Dev']);
    await expect(colours.nth(0)).toHaveClass(/sl-teal/);

    // Delete one from its menu: its scenes stay, with no storyline.
    await row(page, 'B · Dev')
      .getByRole('button', { name: 'B · Dev', exact: true })
      .click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete storyline…' }).click();
    await expect(dialog).toContainText('Its one scene stays in the script, with no storyline.');
    await dialog.getByRole('button', { name: 'Delete storyline' }).click();
    await expect(row(page, 'No storyline').getByRole('button', { name: /^Scene 2/ })).toBeVisible();
    await expect(colours.nth(1)).toHaveClass(/sl-none/);
  });

  test('cards: plan a scene on the timeline, then write it', async ({ page }) => {
    await open(page);
    await block(page, 'Scene 1').click();
    await timeline(page).getByRole('button', { name: 'Block', exact: true }).click();
    // A card after the selected scene, its synopsis ready to type.
    await expect(details(page)).toContainText('Card · No storyline');
    await expect(details(page).getByRole('textbox', { name: 'Synopsis' })).toBeFocused();
    await page.keyboard.type('Maya dives at night.');
    await page.keyboard.press('Enter');
    await expect(block(page, 'Card: Maya dives at night.')).toBeFocused();
    await expect
      .poll(() => outline(page))
      .toEqual([
        '# Act One',
        'EXT. HARBOUR WALL - NIGHT',
        '= Maya lands in the rain.',
        '[[Card: — Maya dives at night.]]',
        'INT. OFFICE - DAY',
        '# Act Two',
        'EXT. COAST ROAD - DAWN',
      ]);

    // Write this scene: an empty heading there, the synopsis as its note.
    await details(page).getByRole('button', { name: 'Write this scene' }).click();
    await expect(script(page)).toBeFocused();
    await page.keyboard.type('EXT. THE NARROWS - NIGHT');
    await expect
      .poll(() => outline(page))
      .toEqual([
        '# Act One',
        'EXT. HARBOUR WALL - NIGHT',
        '= Maya lands in the rain.',
        'EXT. THE NARROWS - NIGHT',
        '= Maya dives at night.',
        'INT. OFFICE - DAY',
        '# Act Two',
        'EXT. COAST ROAD - DAWN',
      ]);
    await expect(block(page, 'Scene 2: The narrows')).toBeVisible();

    // A card can be deleted; a written scene can't be, from here.
    await block(page, 'Scene 2').focus();
    await page.keyboard.press('Delete');
    await expect(block(page, 'Scene 2: The narrows')).toBeVisible();
  });

  test('ideas: placed by dragging into a row, and back', async ({ page }) => {
    await open(page);
    const ideas = row(page, 'Ideas');
    await ideas.getByRole('button', { name: '+ Idea' }).click();
    await page.keyboard.type('Flashback: the 1998 wreck');
    await page.keyboard.press('Enter');
    const idea = ideas.getByRole('button', { name: 'Idea: Flashback: the 1998 wreck' });
    await expect(idea).toBeFocused();

    // Into the row, just before the coast road: the start of Act Two.
    await drag(page, idea, await leftEdgeOf(block(page, 'Scene 3')));
    await expect
      .poll(() => outline(page))
      .toEqual([
        '# Act One',
        'EXT. HARBOUR WALL - NIGHT',
        '= Maya lands in the rain.',
        'INT. OFFICE - DAY',
        '# Act Two',
        '[[Card: — Flashback: the 1998 wreck]]',
        'EXT. COAST ROAD - DAWN',
      ]);
    await expect(idea).toBeHidden();

    // And back: the card leaves the script, the idea returns.
    const card = block(page, 'Card: Flashback');
    const ideasBox = (await ideas.boundingBox())!;
    await drag(page, card, { x: ideasBox.x + 300, y: ideasBox.y + ideasBox.height / 2 });
    await expect(idea).toBeVisible();
    expect((await outline(page)).some((l) => l.startsWith('[[Card'))).toBe(false);
  });

  test('acts: start one at a scene, rename it, remove it', async ({ page }) => {
    await open(page);
    await block(page, 'Scene 2').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Start an act here' }).click();
    const name = timeline(page).getByRole('textbox', { name: 'Act name' });
    await expect(name).toBeFocused();
    await page.keyboard.type('Midpoint');
    await page.keyboard.press('Enter');
    await expect.poll(() => outline(page)).toContain('# Midpoint');
    const act = timeline(page).getByRole('button', { name: 'Act: Midpoint' });
    await expect(act).toBeFocused();
    expect((await outline(page)).slice(2, 5)).toEqual([
      '= Maya lands in the rain.',
      '# Midpoint',
      'INT. OFFICE - DAY',
    ]);
    await page.keyboard.press('Delete');
    await expect(act).toBeHidden();
    await expect.poll(() => outline(page)).not.toContain('# Midpoint');
  });

  test('full screen, and back to the page', async ({ page }) => {
    await open(page);
    await timeline(page).getByRole('button', { name: 'Full-screen timeline' }).click();
    await expect(timeline(page)).toHaveAttribute('data-full', '');
    await expect(page.locator('.titlebar')).toBeHidden();
    await expect(timeline(page).getByRole('heading')).toContainText('Story timeline');
    await page.keyboard.press('Escape');
    await expect(timeline(page)).not.toHaveAttribute('data-full', '');
    await expect(page.locator('.titlebar')).toBeVisible();

    // Go to scene from full screen: back to the page, at the scene.
    await timeline(page).getByRole('button', { name: 'Full-screen timeline' }).click();
    await block(page, 'Scene 3').dblclick();
    await expect(timeline(page)).not.toHaveAttribute('data-full', '');
    await expect(script(page)).toBeFocused();
    await expect(page.locator('.statusbar')).toContainText('Scene 3');
    // The caret's scene is the timeline's selection.
    await expect(details(page)).toContainText('Scene 3 · No storyline');
  });

  test('the playhead is in the caret’s scene, and stops above the ideas', async ({ page }) => {
    await open(page);
    await script(page).getByText('Gulls.').click();
    await expect(page.locator('.statusbar')).toContainText('Scene 3');
    const line = page.locator('.timeline-playhead');
    // By page, short scenes push the blocks after them right of their pages.
    for (const mode of ['By page', 'By scene']) {
      await timeline(page).getByRole('button', { name: mode }).click();
      const at = (await line.boundingBox())!;
      const scene = (await block(page, 'Scene 3').boundingBox())!;
      expect(at.x + at.width / 2).toBeGreaterThanOrEqual(scene.x);
      expect(at.x + at.width / 2).toBeLessThanOrEqual(scene.x + scene.width);
      const ideas = (await row(page, 'Ideas').boundingBox())!;
      expect(at.y + at.height).toBeLessThanOrEqual(ideas.y + 1);
    }
  });
});

test('restoring an earlier version brings back its storylines and ideas', async ({ page }) => {
  await open(page);
  await addStoryline(page, 'Maya');
  const ideas = row(page, 'Ideas');
  await ideas.getByRole('button', { name: '+ Idea' }).click();
  await page.keyboard.type('Dev lies to the coastguard');
  await page.keyboard.press('Enter');
  const idea = ideas.getByRole('button', { name: 'Idea: Dev lies to the coastguard' });
  await expect(idea).toBeVisible();

  await page.getByRole('button', { name: 'History', exact: true }).click();
  await page.getByRole('button', { name: 'Save snapshot…' }).click();
  await page.getByLabel('Name').fill('Planned');
  await page.getByRole('button', { name: 'Save snapshot', exact: true }).click();

  // Both go; then the snapshot is restored. Deleting an idea asks first: it has no undo.
  await idea.focus();
  await page.keyboard.press('Delete');
  const ask = page.getByRole('dialog', { name: 'Delete this idea?' });
  await expect(ask).toContainText('Dev lies to the coastguard');
  await page.keyboard.press('Escape');
  await expect(ask).toBeHidden();
  await expect(idea).toBeFocused();
  await page.keyboard.press('Delete');
  await ask.getByRole('button', { name: 'Delete idea' }).click();
  await expect(idea).toBeHidden();
  await row(page, 'A · Maya')
    .getByRole('button', { name: 'A · Maya', exact: true })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete storyline…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete storyline' }).click();
  await expect(row(page, 'A · Maya')).toHaveCount(0);

  await page.getByRole('button', { name: /^Planned/ }).click();
  await page.getByRole('button', { name: 'Restore this version' }).click();
  await expect(row(page, 'A · Maya')).toBeVisible();
  await expect(idea).toBeVisible();
});
