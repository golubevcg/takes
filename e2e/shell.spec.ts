import { expect, test, type Page } from '@playwright/test';

async function box(page: Page, selector: string) {
  const b = await page.locator(selector).first().boundingBox();
  if (!b) throw new Error(`${selector} is not visible`);
  return b;
}

test.describe('app shell', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
  });

  test('has the title bar, workspace and status bar', async ({ page }) => {
    await expect(page.getByRole('banner')).toBeVisible();
    const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('listitem');
    // Development builds open the synthetic "Low Tide" script.
    await expect(crumbs).toHaveText(['Low Tide']);
    await expect(crumbs.last()).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('main', { name: 'Script' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Script text' })).toBeFocused();
    await expect(page.getByRole('contentinfo')).toContainText(/Page 1 of \d+/);
    await expect(page.getByRole('contentinfo')).toContainText('Action');
  });

  test('matches the layout measurements', async ({ page }) => {
    const titlebar = await box(page, '.titlebar');
    const statusbar = await box(page, '.statusbar');
    const firstPage = await box(page, '.page');
    const toolbar = await box(page, '.element-toolbar');

    expect(titlebar.height).toBe(45); // 44 px + 1 px border
    expect(statusbar.height).toBe(29); // 28 px + 1 px border
    expect(firstPage.width).toBe(816); // 8.5 in at 96 dpi
    expect(firstPage.height).toBe(1056); // 11 in
    expect(firstPage.y - (titlebar.y + titlebar.height)).toBe(40);
    // Toolbar: 14 px left of the page, 40 px below its top edge.
    expect(firstPage.x - (toolbar.x + toolbar.width)).toBe(14);
    expect(toolbar.y - firstPage.y).toBe(40);
  });

  test('on Windows, the window buttons end the title bar at its full height', async ({ page }) => {
    // The browser has no window to control; this shows the Windows title bar's layout.
    await page.goto('/?window-controls=custom');
    const bar = page.getByRole('banner');
    const buttons = bar.locator('.window-button');
    await expect(buttons).toHaveCount(3);
    for (const name of ['Minimize', 'Maximize', 'Close']) {
      await expect(bar.getByRole('button', { name, exact: true })).toBeVisible();
    }
    const titlebar = await box(page, '.titlebar');
    const close = await box(page, '.window-close');
    expect(close.height).toBe(44);
    expect(close.y).toBe(titlebar.y);
    expect(close.x + close.width).toBe(titlebar.x + titlebar.width);
    // Like the system's own buttons, they take no Tab stop.
    await expect(buttons.first()).toHaveAttribute('tabindex', '-1');
  });

  test('keeps the toolbar in place while the pages scroll', async ({ page }) => {
    const before = await box(page, '.element-toolbar');
    await page.locator('.workspace').evaluate((el) => el.scrollBy(0, 600));
    const after = await box(page, '.element-toolbar');
    expect(after.y).toBe(before.y);
    expect(after.x).toBe(before.x);
  });

  test('toolbar is quiet at rest and opaque on hover', async ({ page }) => {
    const toolbar = page.locator('.element-toolbar');
    await expect(toolbar).toHaveCSS('opacity', '0.75');
    await toolbar.hover();
    await expect(toolbar).toHaveCSS('opacity', '1');
  });

  test('pages use Courier Prime at 12 pt with 6 lines per inch', async ({ page }) => {
    const el = page.locator('.script-text .el').first();
    await expect(el).toHaveCSS('font-size', '16px');
    await expect(el).toHaveCSS('line-height', '16px');
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return document.fonts.check('16px "Courier Prime"') && document.fonts.check('13px Inter');
    });
    expect(loaded).toBe(true);
  });
});

test.describe('theme', () => {
  test('follows the OS setting by default', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(18, 18, 20)');
  });

  test('toggle switches theme, persists, and returns to following the OS', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'light');

    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('.page').first()).toHaveCSS('background-color', 'rgb(35, 35, 38)');

    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'dark');

    await page.getByRole('button', { name: 'Switch to light theme' }).click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    expect(await page.evaluate(() => localStorage.getItem('takes.theme'))).toBeNull();
  });
});

test.describe('keyboard', () => {
  // WebKit skips buttons on Tab unless macOS "Keyboard navigation" is on,
  // so Tab order is checked in Chromium only.
  const tabSkipReason = 'Tab order depends on macOS keyboard settings';

  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    // The script has focus on start (Tab there changes the element): start from the first control.
    await expect(page.locator('.script-text')).toBeFocused();
    await page.getByRole('button', { name: 'Sidebar' }).focus();
  });

  test('every control is reachable with Tab', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', tabSkipReason);
    const names: string[] = ['Sidebar'];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      names.push(
        await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''),
      );
    }
    expect(names).toEqual([
      'Sidebar',
      'Branch: main',
      'Switch to dark theme',
      'Find',
      'Focus mode',
      'Action', // the toolbar is one Tab stop, on the current element
      'Script text',
    ]);
  });

  test('toolbar arrows move between buttons and Enter selects an element', async ({ page }) => {
    await page.getByRole('button', { name: 'Dialogue' }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: 'Transition' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Transition' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('contentinfo')).toContainText('Transition');
    await expect(page.getByRole('contentinfo')).toContainText('Scene Heading');
    // Choosing an element returns to the script; Escape goes back to the toolbar.
    await expect(page.locator('.script-text')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Transition' })).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByRole('button', { name: 'Notes' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: 'Scene Heading' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.script-text')).toBeFocused();
  });

  test('F6 and Shift+F6 move between the title bar, toolbar, script and History', async ({
    page,
  }) => {
    const script = page.locator('.script-text');
    await script.focus();
    await page.keyboard.press('F6');
    await expect(page.getByRole('button', { name: 'Sidebar' })).toBeFocused();
    await page.keyboard.press('F6');
    await expect(page.getByRole('button', { name: 'Action' })).toBeFocused();
    await page.keyboard.press('F6');
    await expect(script).toBeFocused();

    await page.getByRole('button', { name: 'History', exact: true }).click();
    await script.focus();
    await page.keyboard.press('F6');
    await expect(
      page.getByRole('complementary', { name: 'History' }).getByRole('button').first(),
    ).toBeFocused();
    await page.keyboard.press('Shift+F6');
    await expect(script).toBeFocused();
    await page.keyboard.press('Shift+F6');
    await expect(page.getByRole('button', { name: 'Action' })).toBeFocused();
  });

  test('Cmd/Ctrl+\\, +T and +H show and hide the sidebar, timeline and History', async ({
    page,
  }) => {
    const mac = process.platform === 'darwin';
    const script = page.locator('.script-text');
    const sidebar = page.getByRole('complementary', { name: 'Project sidebar' });
    const history = page.getByRole('complementary', { name: 'History' });
    const timeline = page.locator('.timeline');
    await script.focus();

    await page.keyboard.press('ControlOrMeta+t');
    await expect(timeline).toBeVisible();
    await expect(page.getByRole('button', { name: 'Timeline', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.keyboard.press('ControlOrMeta+t');
    await expect(timeline).toBeHidden();

    await page.keyboard.press(mac ? 'Meta+Shift+h' : 'Control+h');
    await expect(history).toBeVisible();
    await page.keyboard.press(mac ? 'Meta+Shift+h' : 'Control+h');
    await expect(history).toBeHidden();

    await page.keyboard.press('ControlOrMeta+Backslash');
    await expect(sidebar).toBeVisible();
    // Hidden with the focus in it, the focus goes back to the script.
    await sidebar.getByRole('treeitem').first().focus();
    await page.keyboard.press('ControlOrMeta+Backslash');
    await expect(sidebar).toBeHidden();
    await expect(script).toBeFocused();

    // The tooltips say so.
    if (!mac) {
      await expect(page.getByRole('button', { name: 'Sidebar' })).toHaveAttribute(
        'title',
        'Sidebar (Ctrl+\\)',
      );
      await expect(page.getByRole('button', { name: 'Timeline', exact: true })).toHaveAttribute(
        'title',
        'Timeline (Ctrl+T)',
      );
      await expect(page.getByRole('button', { name: 'History', exact: true })).toHaveAttribute(
        'title',
        'History (Ctrl+H)',
      );
    }
  });

  test('focused controls show a visible focus ring', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', tabSkipReason);
    await page.keyboard.press('Tab');
    const outline = await page.evaluate(() => {
      const s = getComputedStyle(document.activeElement!);
      return `${s.outlineStyle} ${s.outlineWidth}`;
    });
    expect(outline).toBe('solid 2px');
  });
});

test.describe('focus mode', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await expect(page.locator('.script-text')).toBeFocused();
  });

  test('shows the page only, with the current block sharp and the rest dimmed', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Focus mode' }).click();
    const script = page.locator('.script-text');
    await expect(script).toBeFocused();
    await expect(page.locator('.titlebar')).toBeHidden();
    await expect(page.locator('.statusbar')).toBeHidden();
    await expect(page.locator('.element-toolbar')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Esc exit focus' })).toBeVisible();
    await expect(page.locator('.focus-footer')).toContainText(/Page 1 of \d+/);
    await expect(page.locator('.focus-footer')).toContainText('Typewriter scrolling on');

    // The caret in a speech: the cue and its dialogue are sharp, the rest is dimmed.
    await page.evaluate(() => {
      const hook = window.__takes!;
      hook.caretToElement(hook.boxes().findIndex((b) => b.type === 'dialogue'));
    });
    const sharp = script.locator('> .focus-current');
    await expect(sharp.first()).toHaveClass(/el-character/);
    await expect(sharp.last()).toHaveClass(/el-dialogue/);
    const color = (selector: string) =>
      script
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).color);
    expect(await color('> .focus-current')).not.toBe(await color('> .el-sceneHeading'));

    // Esc goes back to the window as it was.
    await page.keyboard.press('Escape');
    await expect(page.locator('.titlebar')).toBeVisible();
    await expect(page.locator('.element-toolbar')).toBeVisible();
    await expect(script).toBeFocused();
    await expect(script.locator('> .focus-current')).toHaveCount(0);
  });

  test('typewriter scrolling keeps the caret line in the middle', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+Shift+f');
    await expect(page.locator('.titlebar')).toBeHidden();
    const offset = () =>
      page.evaluate(() => {
        const hook = window.__takes!;
        hook.caretToElement(Math.floor(hook.boxes().length / 2));
        const view = hook.controller.view;
        const { top, bottom } = view.coordsAtPos(view.state.selection.head);
        const box = document.querySelector('.workspace')!.getBoundingClientRect();
        return (top + bottom) / 2 - (box.top + box.height / 2);
      });
    expect(Math.abs(await offset())).toBeLessThan(10);
    await page.keyboard.type(' and more');
    const after = await page.evaluate(() => {
      const view = window.__takes!.controller.view;
      const { top, bottom } = view.coordsAtPos(view.state.selection.head);
      const box = document.querySelector('.workspace')!.getBoundingClientRect();
      return (top + bottom) / 2 - (box.top + box.height / 2);
    });
    expect(Math.abs(after)).toBeLessThan(10);

    // Turned off, it stays off.
    await page.getByRole('button', { name: 'Typewriter scrolling on' }).click();
    await expect(page.getByRole('button', { name: 'Typewriter scrolling off' })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+Shift+f');
    await expect(page.locator('.titlebar')).toBeVisible();
    await page.reload();
    await page.keyboard.press('ControlOrMeta+Shift+f');
    await expect(page.getByRole('button', { name: 'Typewriter scrolling off' })).toBeVisible();
  });
});

test.describe('preferences', () => {
  test('theme, typewriter scrolling and the script’s own settings', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await expect(page.locator('.script-text')).toBeFocused();
    const dialog = page.getByRole('dialog', { name: 'Preferences' });

    await page.getByRole('button', { name: 'Preferences' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByText('Dark', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // This script: scene numbers in the margins, and one blank line before headings.
    const heading = page.locator('.script-text .el-sceneHeading').first();
    await expect(heading).not.toHaveAttribute('data-scene-number');
    await dialog.getByLabel('Scene numbers in the margins, on screen and in the PDF').check();
    await expect(heading).toHaveAttribute('data-scene-number', '1');
    await dialog.getByText('1 blank line', { exact: true }).click();
    await expect(page.locator('.script-text')).toHaveAttribute('data-heading-space', '1');
    await dialog.getByLabel('Typewriter scrolling in focus mode').uncheck();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.script-text')).toBeFocused();

    // Cmd/Ctrl+, opens it again, as it was left.
    await page.keyboard.press('ControlOrMeta+Comma');
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByLabel('Scene numbers in the margins, on screen and in the PDF'),
    ).toBeChecked();
    await expect(dialog.getByLabel('Typewriter scrolling in focus mode')).not.toBeChecked();
    await expect(dialog.getByRole('radio', { name: 'Dark' })).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.keyboard.press('ControlOrMeta+Shift+f');
    await expect(page.getByRole('button', { name: 'Typewriter scrolling off' })).toBeVisible();
  });
});

test('the menu bar’s items do what their shortcuts do', async ({ page }) => {
  // macOS only, in the app: here an event stands in for choosing an item (src/app/menu.ts).
  const choose = (id: string) =>
    page.evaluate((item) => {
      window.dispatchEvent(new CustomEvent('takes-menu', { detail: item }));
    }, id);
  await page.goto('/?empty');
  await expect(page.locator('.script-text')).toBeFocused();
  await page.keyboard.type('int. kitchen - day');
  await choose('undo');
  await expect(page.locator('.script-text')).not.toContainText('KITCHEN');
  await choose('redo');
  await expect(page.locator('.script-text')).toContainText('INT. KITCHEN - DAY');
  await choose('timeline');
  await expect(page.locator('.timeline')).toBeVisible();
  await choose('timeline');
  await expect(page.locator('.timeline')).toBeHidden();
  await choose('preferences');
  await expect(page.getByRole('dialog', { name: 'Preferences' })).toBeVisible();
  await page.keyboard.press('Escape');
  const [download] = await Promise.all([page.waitForEvent('download'), choose('export:fdx')]);
  expect(download.suggestedFilename()).toMatch(/\.fdx$/);
  await choose('open');
  await expect(page.getByRole('button', { name: /New script/ })).toBeVisible();
});

test.describe('find and replace', () => {
  test('finds as you type, moves between matches, and replaces', async ({ page }) => {
    await page.goto('/?empty');
    await page.waitForFunction(() => window.__takes !== undefined);
    const script = page.locator('.script-text');
    await expect(script).toBeFocused();
    await page.keyboard.type('INT. HARBOUR - NIGHT');
    await page.keyboard.press('Enter');
    await page.keyboard.type('The tide turns. Tide tables on the wall. The tide.');

    await page.keyboard.press('ControlOrMeta+f');
    const bar = page.getByRole('search', { name: 'Find and replace' });
    const find = bar.getByRole('textbox', { name: 'Find' });
    await expect(find).toBeFocused();
    await find.fill('tide');
    await expect(bar).toContainText('1 of 3');
    await expect(script.locator('.find-match')).toHaveCount(3);
    await expect(script.locator('.find-current')).toHaveText('tide');
    await page.keyboard.press('Enter');
    await expect(bar).toContainText('2 of 3');
    await page.keyboard.press('Shift+Enter');
    await expect(bar).toContainText('1 of 3');

    await bar.getByRole('button', { name: 'Match case' }).click();
    await expect(bar).toContainText('1 of 2');
    await bar.getByRole('button', { name: 'Match case' }).click();

    await bar.getByRole('button', { name: 'Replace', exact: true }).click();
    const replace = bar.getByRole('textbox', { name: 'Replace with' });
    await replace.fill('sea');
    await page.keyboard.press('Enter');
    await expect(bar).toContainText('1 of 2');
    await bar.getByRole('button', { name: 'Replace all' }).click();
    await expect(bar).toContainText('No results');
    expect(await page.evaluate(() => window.__takes!.fountain())).toContain(
      'The sea turns. sea tables on the wall. The sea.',
    );

    // One undo brings back what Replace all changed.
    await page.keyboard.press('Escape');
    await expect(bar).toBeHidden();
    await expect(script).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    expect(await page.evaluate(() => window.__takes!.fountain())).toContain(
      'The sea turns. Tide tables on the wall. The tide.',
    );

    // Opening over a selection finds it.
    await page.getByRole('button', { name: 'Find' }).click();
    await expect(find).toBeFocused();
  });
});

test('a click on the page count shows the word count, and it stays', async ({ page }) => {
  await page.goto('/?empty');
  await page.waitForFunction(() => window.__takes !== undefined);
  await page.keyboard.type('INT. HARBOUR - NIGHT');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Rain sheets across black water.');
  const counts = page.getByRole('button', { name: /^Page 1 of 1/ });
  await expect(counts).toHaveText('Page 1 of 1');
  await counts.click();
  await expect(counts).toHaveText('Page 1 of 1·8 words');
  await page.locator('.script-text').focus();
  await page.keyboard.type(' Then more.');
  await expect(counts).toHaveText('Page 1 of 1·10 words');
  await page.reload();
  await expect(page.getByRole('button', { name: /^Page 1 of/ })).toContainText('words');
});
