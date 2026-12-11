/**
 * Takes the documentation's screenshots into docs/images, from the example script
 * low-tide.fountain: `npm run docs:screenshots`. Run it after a change to the UI.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const SCRIPT = readFileSync(new URL('./low-tide.fountain', import.meta.url), 'utf8');
const IMAGES = new URL('../images/', import.meta.url);

const shot = async (page: Page, name: string) => {
  // Nothing hovered, and the caret not caught between blinks.
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  const path = decodeURIComponent(new URL(`${name}.png`, IMAGES).pathname).replace(
    /^\/(\w:)/,
    '$1',
  );
  await page.screenshot({ path, animations: 'disabled', caret: 'initial' });
};

/** The same picture in both themes: `name` and `name-dark`. Ends in the light one. */
const shotInBothThemes = async (page: Page, name: string) => {
  const theme = page.getByRole('button', { name: /(dark|light) theme/i });
  await shot(page, name);
  await theme.click();
  await shot(page, `${name}-dark`);
  await theme.click();
};

const timeline = (page: Page) => page.locator('.timeline');
const history = (page: Page) => page.getByRole('complementary', { name: 'History' });
const tree = (page: Page) => page.getByRole('tree', { name: 'Project' });
const pill = (page: Page, name: string) => page.getByRole('button', { name: `Branch: ${name}` });

/** The example script in a project of its own, in a window like the Windows app's. */
async function open(page: Page) {
  await page.clock.install({ time: new Date(2026, 11, 6, 16, 10) });
  await page.goto('/?empty&window-controls=custom');
  await page.waitForFunction(() => window.__takes !== undefined);
  await page.evaluate((text) => window.__takes!.loadFountain(text), SCRIPT);
  await expect(page.locator('.script-text')).toContainText('HARBOUR WALL');
}

async function add(page: Page, item: string, name: string) {
  await page.getByRole('button', { name: 'Add to project' }).click();
  await page.getByRole('menuitem', { name: item }).click();
  const input = tree(page).getByRole('textbox', { name: 'Name' });
  await expect(input).toBeFocused();
  await input.fill(name);
  await page.keyboard.press('Enter');
}

/** Puts the caret at the end of the first element that starts with `prefix`. */
async function caretAfter(page: Page, prefix: string) {
  await page.evaluate((p) => {
    const els = [...document.querySelectorAll<HTMLElement>('.workspace .script-text > p.el')];
    window.__takes!.caretToElement(els.findIndex((el) => el.textContent?.startsWith(p)));
  }, prefix);
}

async function typeAfter(page: Page, prefix: string, words: string) {
  await caretAfter(page, prefix);
  await page.keyboard.type(words);
}

/** A series with two episodes, open on the pilot. */
async function openSeries(page: Page) {
  await open(page);
  await page.getByRole('button', { name: 'Sidebar' }).click();
  await add(page, 'New episode', '102 · Undertow');
  await add(page, 'New episode', '103 · Slack Water');
  const pilot = tree(page).getByRole('treeitem', { name: /^101/ });
  await pilot.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await tree(page).getByRole('textbox', { name: 'Name' }).fill('101 · Pilot');
  await page.keyboard.press('Enter');
  await pilot.click();
  await expect(page.locator('.breadcrumb')).toContainText('101 · Pilot');
  await page.waitForFunction(() => (window.__takes?.pageCount() ?? 0) > 3);
}

async function storylines(page: Page) {
  await page.getByRole('button', { name: 'Timeline', exact: true }).click();
  const lines = [
    ['Maya', 'Finding her father'],
    ['Dev', 'The tides'],
    ['Rosalind', 'What she knows'],
  ] as const;
  for (const [name, about] of lines) {
    await timeline(page).getByRole('button', { name: '+ Storyline' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
    await dialog.getByRole('textbox', { name: 'What it’s about' }).fill(about);
    await dialog.getByRole('button', { name: 'Add storyline' }).click();
    await expect(dialog).toBeHidden();
  }
  const places: ReadonlyArray<[block: RegExp, line: string]> = [
    [/^Scene 1:/, 'Maya'],
    [/^Scene 2:/, 'Dev'],
    [/^Scene 3:/, 'Rosalind'],
    [/^Scene 4:/, 'Maya'],
    [/^Scene 5:/, 'Maya'],
    [/^Scene 6:/, 'Dev'],
    [/^Scene 7:/, 'Dev'],
    [/^Card.*Night dive/, 'Maya'],
    [/^Card.*The page/, 'Rosalind'],
    [/^Scene 8:/, 'Maya'],
  ];
  const storyline = timeline(page).getByRole('combobox', { name: 'Storyline' });
  for (const [block, line] of places) {
    await timeline(page).getByRole('button', { name: block }).click();
    if (!(await storyline.isVisible())) {
      await timeline(page).getByRole('button', { name: 'Edit card' }).click();
    }
    const option = storyline.locator('option', { hasText: line });
    await storyline.selectOption(await option.getAttribute('value'));
  }
  const ideas = timeline(page).getByRole('group', { name: 'Ideas' });
  for (const idea of ['Flashback: the 1998 flood', 'Dev lies to the coastguard']) {
    await ideas.getByRole('button', { name: '+ Idea' }).click();
    await page.keyboard.type(idea);
    await page.keyboard.press('Enter');
  }
}

async function saveSnapshot(page: Page, name: string) {
  await page.getByRole('button', { name: 'Save snapshot…' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Save snapshot', exact: true }).click();
  await expect(history(page).getByText(name, { exact: true })).toBeVisible();
}

/** main and alt-ending, each with changes of its own, written over a few days. */
async function branches(page: Page) {
  const at = (day: number, hour: number, minute: number) =>
    page.clock.setSystemTime(new Date(2026, 11, day, hour, minute));
  await at(3, 10, 20);
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await saveSnapshot(page, 'First full draft');
  await at(5, 21, 40);
  await history(page).getByRole('button', { name: 'New branch…' }).click();
  await page.getByLabel('Name').fill('alt-ending');
  await page.getByRole('button', { name: 'Start branch' }).click();
  await expect(pill(page, 'alt-ending')).toBeVisible();
  await typeAfter(page, 'Far out, a light.', ' Then a second one, beside it.');
  await typeAfter(page, 'Behind the light', ' Maya steps off the wall, towards it.');
  await typeAfter(page, 'Grey light. The harbour', ' A dog barks at the place where the sea was.');
  await saveSnapshot(page, 'Maya walks out');
  await at(6, 15, 30);
  await pill(page, 'alt-ending').click();
  await page.getByRole('menuitemradio', { name: 'main' }).click();
  await expect(pill(page, 'main')).toBeVisible();
  await typeAfter(page, 'Behind the light', ' Dev takes her hand.');
  await saveSnapshot(page, 'Dev stays with her');
  await at(6, 16, 10);
  await typeAfter(page, 'They look at each other', ' Then at the floor.');
}

test('writing', async ({ page }) => {
  await openSeries(page);
  await caretAfter(page, "Tide's never early.");
  await page.locator('.workspace').evaluate((el) => el.scrollTo({ top: 0 }));
  await shotInBothThemes(page, 'writing');
});

test('focus mode', async ({ page }) => {
  await openSeries(page);
  await caretAfter(page, 'Every boat in');
  await page.getByRole('button', { name: 'Focus mode' }).click();
  await shot(page, 'focus');
});

test('timeline', async ({ page }) => {
  await openSeries(page);
  await storylines(page);
  await timeline(page)
    .getByRole('button', { name: /^Scene 4:/ })
    .click();
  await timeline(page).getByRole('button', { name: 'Go to scene' }).click();
  await page.getByRole('button', { name: 'Sidebar' }).click();
  await timeline(page).getByRole('button', { name: 'By scene' }).click();
  await shotInBothThemes(page, 'timeline');
  await timeline(page).getByRole('button', { name: 'Full-screen timeline' }).click();
  await timeline(page)
    .getByRole('button', { name: /^Card.*Night dive/ })
    .click();
  await shot(page, 'timeline-full');
});

test('history and branches', async ({ page }) => {
  await open(page);
  await branches(page);
  await history(page).getByRole('button', { name: 'alt-ending', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Compare' })).toBeVisible();
  await page.getByText('CUT TO BLACK.').last().scrollIntoViewIfNeeded();
  await shotInBothThemes(page, 'branches');
  await history(page).getByText('First full draft', { exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Compare' })).toBeVisible();
  await shot(page, 'history');
  await page.keyboard.press('Escape');
  await pill(page, 'main').click();
  await page.getByRole('menuitem', { name: 'Bring alt-ending into main…' }).click();
  await expect(page.getByRole('region', { name: 'Bring alt-ending into main' })).toBeVisible();
  await shot(page, 'merge');
});

test('notes', async ({ page }) => {
  await openSeries(page);
  await add(page, 'New note', 'Tides');
  await expect(page.locator('.note-text')).toBeFocused();
  const lines = [
    '# What the sea is doing',
    'High water comes two minutes sooner every night, from the first of August.',
    '## Rules',
    '- It only takes what was promised to it.',
    'It gives back metal first: torches, keys, bells.',
    'Nobody in town talks about it. They all do it at once.',
    '',
    '## Still to decide',
    '1. Does Tomas come back the same?',
    'Who tore out the page, if it was not the sea?',
  ];
  for (const [i, line] of lines.entries()) {
    if (i) await page.keyboard.press('Enter');
    await page.keyboard.type(line);
  }
  await shot(page, 'notes');
});

test('find, and preferences', async ({ page }) => {
  await openSeries(page);
  await page.locator('.script-text').focus();
  await page.keyboard.press('ControlOrMeta+f');
  await page.keyboard.type('tide');
  await shot(page, 'find');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+,');
  await expect(page.getByRole('dialog')).toBeVisible();
  await shot(page, 'preferences');
});
