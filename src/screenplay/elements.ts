/**
 * Screenplay element types and the Enter/Tab flow (Final Draft conventions).
 * Pure data: shared by the editor, the pagination engine, the toolbar and the status bar.
 */

export type ElementType =
  | 'sceneHeading'
  | 'action'
  | 'character'
  | 'parenthetical'
  | 'dialogue'
  | 'transition'
  | 'shot'
  | 'general';

export interface ElementInfo {
  type: ElementType;
  /** Name shown in the UI (status bar, tooltips). */
  label: string;
  /** Two-letter code shown on the element toolbar. */
  code: string;
  /** Element created by Enter at the end of this one. */
  enter: ElementType;
  /** Element this one becomes on Tab, if any. */
  tab: ElementType | null;
  /** Text is always upper case. */
  uppercase: boolean;
}

export const ELEMENTS: readonly ElementInfo[] = [
  {
    type: 'sceneHeading',
    label: 'Scene Heading',
    code: 'SH',
    enter: 'action',
    tab: null,
    uppercase: true,
  },
  {
    type: 'action',
    label: 'Action',
    code: 'AC',
    enter: 'action',
    tab: 'character',
    uppercase: false,
  },
  {
    type: 'character',
    label: 'Character',
    code: 'CH',
    enter: 'dialogue',
    tab: 'transition',
    uppercase: true,
  },
  {
    type: 'parenthetical',
    label: 'Parenthetical',
    code: '( )',
    enter: 'dialogue',
    tab: null,
    uppercase: false,
  },
  {
    type: 'dialogue',
    label: 'Dialogue',
    code: 'DI',
    enter: 'action',
    tab: 'parenthetical',
    uppercase: false,
  },
  {
    type: 'transition',
    label: 'Transition',
    code: 'TR',
    enter: 'sceneHeading',
    tab: null,
    uppercase: true,
  },
  { type: 'shot', label: 'Shot', code: 'SHOT', enter: 'action', tab: null, uppercase: true },
  { type: 'general', label: 'General', code: 'GEN', enter: 'general', tab: null, uppercase: false },
];

/** On the element toolbar, in order; Cmd/Ctrl+1…6 follow this order. */
export const TOOLBAR_ELEMENTS: readonly ElementType[] = [
  'sceneHeading',
  'action',
  'character',
  'parenthetical',
  'dialogue',
  'transition',
];

const byType = new Map(ELEMENTS.map((info) => [info.type, info]));

export function elementInfo(type: ElementType): ElementInfo {
  const info = byType.get(type);
  if (!info) throw new Error(`Unknown element type: ${type}`);
  return info;
}

/** Shift+Tab undoes Tab: the element that Tabs into this one. */
export function shiftTabTarget(type: ElementType): ElementType | null {
  const from = ELEMENTS.find((info) => info.tab === type);
  return from ? from.type : null;
}

export interface FlowHint {
  key: 'Enter' | 'Tab';
  next: ElementType;
}

/** What Enter and Tab will do next from this element, for the status bar. */
export function flowHints(type: ElementType): FlowHint[] {
  const { enter, tab } = elementInfo(type);
  const hints: FlowHint[] = [{ key: 'Enter', next: enter }];
  if (tab) hints.push({ key: 'Tab', next: tab });
  return hints;
}

/** Transitions a writer may type in any case; matched against the whole line. */
const KNOWN_TRANSITIONS = new Set([
  'CUT TO:',
  'SMASH CUT TO:',
  'MATCH CUT TO:',
  'JUMP CUT TO:',
  'HARD CUT TO:',
  'QUICK CUT TO:',
  'TIME CUT TO:',
  'FLASH CUT TO:',
  'CUT BACK TO:',
  'BACK TO:',
  'SMASH TO:',
  'DISSOLVE TO:',
  'MATCH DISSOLVE TO:',
  'WIPE TO:',
  'FADE TO:',
  'FADE TO BLACK.',
  'FADE TO BLACK:',
  'FADE TO WHITE.',
  'FADE OUT.',
  'FADE OUT:',
  'CUT TO BLACK.',
  'CUT TO BLACK:',
  'SMASH TO BLACK.',
  'IRIS OUT.',
]);

/**
 * Should an action line become a transition when the writer presses Enter after it?
 * Yes for Fountain's rule (upper case, ending in "TO:") and for a known transition in
 * any case ("cut to:", "Fade out."). Other lines ending in "to:" stay action.
 */
export function isTransitionLine(text: string): boolean {
  if (text.includes('\n')) return false;
  const t = text.trim().replace(/\s+/g, ' ');
  if (KNOWN_TRANSITIONS.has(t.toUpperCase())) return true;
  return /TO:$/.test(t) && t === t.toUpperCase() && /[A-Z]/.test(t);
}
