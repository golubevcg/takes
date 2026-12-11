import { expect, test, type Page } from '@playwright/test';

/** Editor tests start from an empty script (?empty) unless they load one. */
async function openEmpty(page: Page) {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/?empty');
  await expect(page.locator('.script-text')).toBeFocused();
}

/** Type and class of every element, in order. */
async function elements(page: Page) {
  return page.locator('.script-text > p.el').evaluateAll((els) =>
    els.map((el) => ({
      type: [...el.classList].find((c) => c.startsWith('el-'))!.slice(3),
      text: el.textContent ?? '',
    })),
  );
}

const element = (page: Page) => page.locator('.statusbar-element strong');

test.describe('writing flow', () => {
  test.beforeEach(async ({ page }) => openEmpty(page));

  test('Enter and Tab follow the screenplay flow, with automatic upper case', async ({ page }) => {
    await expect(element(page)).toHaveText('Scene Heading');
    await page.keyboard.type('ext. harbour wall - night');
    await page.keyboard.press('Enter');
    await expect(element(page)).toHaveText('Action');
    await page.keyboard.type('Waves slap the stones.');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(element(page)).toHaveText('Character');
    await page.keyboard.type('maya');
    await page.keyboard.press('Enter');
    await expect(element(page)).toHaveText('Dialogue');
    await page.keyboard.type('You came back.');
    await page.keyboard.press('Enter');
    await expect(element(page)).toHaveText('Action');
    await page.keyboard.type('CUT TO:');
    await page.keyboard.press('Enter'); // an action that reads "CUT TO:" becomes a transition

    expect(await elements(page)).toEqual([
      { type: 'sceneHeading', text: 'EXT. HARBOUR WALL - NIGHT' },
      { type: 'action', text: 'Waves slap the stones.' },
      { type: 'character', text: 'MAYA' },
      { type: 'dialogue', text: 'You came back.' },
      { type: 'transition', text: 'CUT TO:' },
      { type: 'sceneHeading', text: '' },
    ]);
  });

  test('typing a scene heading prefix in an action makes it a scene heading', async ({ page }) => {
    await page.keyboard.press('Enter'); // the empty heading becomes an action
    await expect(element(page)).toHaveText('Action');
    await page.keyboard.type('int. kitchen - day');
    await expect(element(page)).toHaveText('Scene Heading');
    expect(await elements(page)).toEqual([{ type: 'sceneHeading', text: 'INT. KITCHEN - DAY' }]);
  });

  test('"(" in empty dialogue starts a parenthetical', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+3'); // character
    await page.keyboard.type('DEV');
    await page.keyboard.press('Enter');
    await page.keyboard.type('(quietly)');
    await page.keyboard.press('Enter');
    await expect(element(page)).toHaveText('Dialogue');
    await page.keyboard.type('Not here.');
    expect(await elements(page)).toEqual([
      { type: 'character', text: 'DEV' },
      { type: 'parenthetical', text: '(quietly)' },
      { type: 'dialogue', text: 'Not here.' },
    ]);
  });

  test('autocompletes character names and scene locations', async ({ page }) => {
    await page.keyboard.type('int. harbourmaster office - night');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.type('rosalind');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Late again.');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');

    await page.keyboard.type('ro');
    const list = page.getByRole('listbox', { name: 'Suggestions' });
    await expect(list.getByRole('option')).toHaveText(['ROSALIND']);
    await page.keyboard.press('Enter'); // accept, then on to dialogue
    await expect(list).toBeHidden();
    await expect(element(page)).toHaveText('Dialogue');

    await page.keyboard.type('Go.');
    await page.keyboard.press('Enter');
    await page.keyboard.type('ext. har');
    await expect(list.getByRole('option')).toHaveText(['HARBOURMASTER OFFICE']);
    await page.keyboard.press('Enter'); // location, then the time of day
    await expect(list.getByRole('option').first()).toHaveText('NIGHT');
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();

    const els = await elements(page);
    expect(els[3]).toEqual({ type: 'character', text: 'ROSALIND' });
    expect(els.at(-1)).toEqual({ type: 'sceneHeading', text: 'EXT. HARBOURMASTER OFFICE - ' });
  });

  test('the toolbar changes the current element and keeps focus in the script', async ({
    page,
  }) => {
    await page.keyboard.type('fade out.');
    await page.getByRole('button', { name: 'Transition' }).click();
    await expect(page.locator('.script-text')).toBeFocused();
    await expect(element(page)).toHaveText('Transition');
    await expect(page.getByRole('button', { name: 'Transition' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await elements(page)).toEqual([{ type: 'transition', text: 'FADE OUT.' }]);
  });

  test('the title bar shows changes since the last snapshot', async ({ page }) => {
    await expect(page.getByRole('status')).toHaveText('');
    await page.keyboard.type('X');
    // Every change is saved; the title bar tells how the script stands against snapshots.
    await expect(page.getByRole('status')).toHaveText('No snapshot yet');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(page.getByRole('status')).toHaveText('');
  });

  test('"^" at the end of a cue puts the speech beside the one before', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+3'); // character
    await page.keyboard.type('MAYA');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Left.');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+3');
    await page.keyboard.type('DEV^');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Right.');
    expect(await elements(page)).toEqual([
      { type: 'character', text: 'MAYA' },
      { type: 'dialogue', text: 'Left.' },
      { type: 'character', text: 'DEV' },
      { type: 'dialogue', text: 'Right.' },
    ]);
    const tops = await page
      .locator('.script-text > p.el')
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    expect(tops[2]).toBe(tops[0]);
    expect(tops[3]).toBe(tops[1]);
    expect(await page.evaluate(() => window.__takes!.fountain())).toContain('DEV ^');
  });
});

test.describe('pages', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await page.waitForFunction(() => window.__takes !== undefined);
    await page.evaluate(() => document.fonts.ready);
  });

  test('every element sits exactly where the pagination engine puts it', async ({ page }) => {
    const mismatches = await page.evaluate(() => {
      const hook = window.__takes!;
      const boxes = hook.boxes();
      const editor = document.querySelector<HTMLElement>('.script-text')!;
      const top = editor.getBoundingClientRect().top;
      const els = [...editor.querySelectorAll<HTMLElement>(':scope > p.el')];
      const left =
        editor.getBoundingClientRect().left + parseFloat(getComputedStyle(editor).paddingLeft);
      const out: string[] = [];
      if (els.length !== boxes.length) out.push(`count ${els.length} vs ${boxes.length}`);
      let dual = 0;
      els.forEach((el, i) => {
        const box = boxes[i]!;
        // First line of the element: page origin + top margin + line × 16 px.
        const expected = box.page * 1088 + 96 + box.line * 16;
        const actual = el.getClientRects()[0]!.top - top;
        if (Math.abs(actual - expected) > 0.5) {
          out.push(`#${i} ${box.type} p${box.page + 1} l${box.line}: ${actual} vs ${expected}`);
        }
        // Dual dialogue: its column, 9.6 px each.
        if (box.dualIndent !== undefined) {
          dual++;
          const x = el.getBoundingClientRect().left - left;
          if (Math.abs(x - box.dualIndent * 9.6) > 0.5) {
            out.push(`#${i} ${box.type} column ${box.dualIndent}: ${x} vs ${box.dualIndent * 9.6}`);
          }
        }
      });
      if (dual === 0) out.push('no dual dialogue in the script');
      return out;
    });
    expect(mismatches.slice(0, 10)).toEqual([]);
  });

  test('draws one sheet per page with page numbers from page 2', async ({ page }) => {
    const count = await page.evaluate(() => window.__takes!.pageCount());
    expect(count).toBeGreaterThanOrEqual(95);
    await expect(page.locator('.page-sheets .page')).toHaveCount(count);
    await expect(page.locator('.page-sheets .page').nth(1).locator('.page-number')).toHaveText(
      '2.',
    );
    await expect(page.getByRole('contentinfo')).toContainText(`Page 1 of ${count}`);
  });

  test('typing stays fast on a 100-page script', async ({ page, browserName }) => {
    test.setTimeout(90_000); // room for three rounds when WebKit stalls
    const measure = () =>
      page.evaluate(async () => {
        const hook = window.__takes!;
        hook.caretToElement(Math.floor(hook.boxes().length / 2));
        const view = hook.controller.view;
        const times: number[] = [];
        for (let i = 0; i < 30; i++) {
          const start = performance.now();
          view.dispatch(view.state.tr.insertText('a'));
          void document.body.offsetHeight; // include layout
          times.push(performance.now() - start);
          await new Promise((r) => requestAnimationFrame(r));
        }
        times.sort((a, b) => a - b);
        return times[7]!; // lower quartile: other tests run in parallel and add noise
      });
    // Typically 5–10 ms in Chromium on a laptop, well inside a 60 Hz frame; Playwright's
    // WebKit on Windows and Linux is a slower port than Safari's (10–25 ms). The limits
    // catch regressions such as rebuilding every decoration on each keystroke (~35 ms).
    const limit = (browserName === 'webkit' ? 40 : 20) * (process.env.CI ? 2 : 1);
    // Best of three: Playwright's WebKit on Windows sometimes stalls for a while under
    // load from the other tests, while a real slowdown shows in every round.
    let best = Infinity;
    for (let round = 0; round < 3 && best >= limit; round++) {
      best = Math.min(best, await measure());
    }
    expect(best).toBeLessThan(limit);
  });

  test('round-trips the script through Fountain', async ({ page }) => {
    const same = await page.evaluate(async () => {
      const hook = window.__takes!;
      const first = hook.fountain();
      await hook.loadFountain(first);
      return hook.fountain() === first;
    });
    expect(same).toBe(true);
  });
});
