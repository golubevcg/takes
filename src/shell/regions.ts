/**
 * F6 and Shift+F6 move between the window's areas, as in most Windows and Linux
 * apps: title bar, sidebar, compare bar, toolbar, the script or note, the timeline,
 * History panel.
 * Esc still goes from the text to the toolbar and back.
 */
const REGIONS = [
  '.titlebar',
  '.sidebar',
  '.compare-bar',
  '.element-toolbar',
  '.script-text',
  '.note-text',
  '.timeline',
  '.history-panel',
];

const TABBABLE =
  'button:not([disabled]):not([tabindex="-1"]), select:not([disabled]), input:not([disabled]), [tabindex="0"]';

/**
 * Focuses the next (step 1) or previous (step -1) visible area. `enter` focuses an
 * area its own way (the script restores its caret); otherwise its first control.
 */
export function moveToRegion(step: 1 | -1, enter: Partial<Record<string, () => void>> = {}): void {
  const regions = REGIONS.flatMap((selector) => {
    const el = document.querySelector<HTMLElement>(selector);
    // Hidden areas (behind the full-screen timeline) are skipped.
    const shown =
      el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    return shown ? [{ selector, el }] : [];
  });
  if (regions.length === 0) return;
  const at = regions.findIndex(({ el }) => el.contains(document.activeElement));
  const index =
    at < 0 ? (step > 0 ? 0 : regions.length - 1) : (at + step + regions.length) % regions.length;
  const { selector, el } = regions[index]!;
  const custom = enter[selector];
  if (custom) custom();
  else el.querySelector<HTMLElement>(TABBABLE)?.focus();
}
