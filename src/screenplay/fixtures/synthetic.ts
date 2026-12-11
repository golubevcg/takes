/**
 * A synthetic screenplay for tests and manual checks: deterministic (seeded) and
 * about 100 pages long. It uses every Fountain feature Takes reads and exercises
 * every pagination rule: long speeches that split, parentheticals, transitions,
 * scene headings near page ends, notes, sections, dual dialogue, a forced break.
 */

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CHARACTERS = ['MAYA', 'DEV', 'ROSALIND', 'TOMAS', 'AUNT JUNE', 'HARBOURMASTER'];
const EXTENSIONS = ['', '', '', '', ' (O.S.)', ' (V.O.)'];
const PREFIXES = ['INT.', 'INT.', 'EXT.', 'EXT.', 'INT./EXT.', 'I/E'];
const LOCATIONS = [
  'HARBOUR WALL',
  "HARBOURMASTER'S OFFICE",
  'ORTEGA HOUSE - KITCHEN',
  'SLIPWAY',
  'THE ANCHOR PUB',
  'COAST ROAD',
  "DEV'S BOAT",
  'LIGHTHOUSE - STAIRWELL',
  'FISH MARKET',
  'CHURCHYARD',
];
const TIMES = ['DAY', 'NIGHT', 'NIGHT', 'DAWN', 'CONTINUOUS', 'LATER', 'MOMENTS LATER'];
const TRANSITIONS = ['CUT TO:', 'SMASH CUT TO:', 'DISSOLVE TO:', 'MATCH CUT TO:'];
const PARENTHETICALS = [
  '(beat)',
  '(quietly)',
  '(not looking up)',
  '(to Dev)',
  '(under her breath)',
  '(laughing despite herself)',
  '(re: the boat)',
];

const ACTION = [
  'Rain sheets across black water.',
  'A single sodium lamp buzzes over the slipway.',
  'Maya hauls the dinghy up the ramp, hand over hand.',
  'Somewhere out in the dark, an engine idles. Then cuts.',
  'Dev stands at the top of the steps, torch pointed at the water.',
  'The kettle screams. Nobody moves to take it off.',
  'Gulls fight over something on the harbour wall.',
  'Rosalind counts the takings twice and frowns both times.',
  'A van with no plates crawls along the coast road.',
  'Tomas sits on an upturned crate, mending a net that does not need mending.',
  'The tide is further out than it should be. Much further.',
  'Aunt June watches from the window, curtain held back with one finger.',
  'Wind rattles the corrugated roof of the fish market.',
  'She checks her phone. No signal. She checks it again anyway.',
  'The lighthouse beam sweeps across the bay, catching a hull that should not be there.',
  'Somebody has scratched a date into the paint of the bollard.',
  'Footsteps on the gravel. They stop when she turns.',
  'The bell over the pub door clatters as the wind takes it.',
  'Dev pours two glasses and pushes one across the table without a word.',
  'Mud sucks at her boots with every step.',
  'A radio crackles to life on the shelf, then falls silent.',
  'The harbourmaster unlocks the logbook drawer and hesitates.',
  'Light comes up grey over the headland.',
  'Something knocks against the hull, slow and regular, like a knuckle on a door.',
];

const DIALOGUE = [
  'Not tonight.',
  "You're late.",
  'Tide was early.',
  "Tide's never early. That's the whole point of a tide.",
  'Whose engine was that?',
  'I did not see anything, and neither did you.',
  'You always say that, and it is never true.',
  'Go home, Maya.',
  'This is my home. That is the problem.',
  'Twenty years I have kept this book. Every boat in, every boat out.',
  'Then where is the page for last Tuesday?',
  'Ask your father.',
  'I would, if anyone could tell me where he is.',
  'Drink your tea.',
  'It is cold.',
  'So is everything else in this town.',
  'Somebody paid for that van, and it was not the council.',
  'Leave it.',
  'I cannot leave it. You know I cannot leave it.',
  'He was a good man, whatever they say now.',
  'Nobody is saying anything. That is what frightens me.',
  'Listen to me. Whatever you think you saw out there, you did not see it.',
  'The tide tables are wrong. I checked them three times.',
  'Then check them a fourth.',
  'Why are you helping me?',
  'Who said I was?',
];

/** Builds the synthetic script. Defaults give about 100 pages. */
export function syntheticScript(seed = 7, scenes = 118): string {
  const random = rng(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const sentences = (bank: readonly string[], min: number, max: number) =>
    Array.from({ length: min + Math.floor(random() * (max - min + 1)) }, () => pick(bank)).join(
      ' ',
    );

  const out: string[] = [
    'Title: Low Tide',
    'Credit: Written by',
    'Author: Synthetic Test Script',
    'Draft date: 6 December 2026',
    'Notes:',
    '   Generated for pagination and Fountain round-trip tests.',
    '   Not a real screenplay.',
    '',
    'FADE IN:',
    '',
  ];

  for (let s = 0; s < scenes; s++) {
    if (s === 0) out.push('# ACT ONE', '');
    if (s === Math.floor(scenes / 3)) out.push('# ACT TWO', '');
    if (s === Math.floor((scenes * 2) / 3)) out.push('# ACT THREE', '');
    if (s === Math.floor(scenes / 2)) out.push('===', '');

    out.push(`${pick(PREFIXES)} ${pick(LOCATIONS)} - ${pick(TIMES)}`, '');
    if (s % 9 === 4) out.push(`= ${pick(ACTION)}`, '');
    if (s % 13 === 6) out.push('[[Check continuity with the tide tables.]]', '');

    // One to three paragraphs of action; now and then a long one that must split.
    const paragraphs = 1 + Math.floor(random() * 3);
    for (let p = 0; p < paragraphs; p++) {
      const long = random() < 0.08;
      let text = sentences(ACTION, long ? 8 : 1, long ? 14 : 4);
      if (random() < 0.1) text = text.replace(/(\w{5,})/, '*$1*');
      out.push(text, '');
    }

    // A conversation.
    const speeches = 2 + Math.floor(random() * 7);
    const a = pick(CHARACTERS);
    let b = pick(CHARACTERS);
    if (b === a) b = CHARACTERS[(CHARACTERS.indexOf(a) + 1) % CHARACTERS.length]!;
    for (let k = 0; k < speeches; k++) {
      const speaker = k % 2 === 0 ? a : b;
      out.push(`${speaker}${pick(EXTENSIONS)}`);
      if (random() < 0.25) out.push(pick(PARENTHETICALS));
      const long = random() < 0.12;
      out.push(sentences(DIALOGUE, long ? 6 : 1, long ? 12 : 3));
      if (random() < 0.15) out.push(pick(PARENTHETICALS), sentences(DIALOGUE, 1, 3));
      out.push('');
      if (random() < 0.3) out.push(sentences(ACTION, 1, 2), '');
    }

    if (s === 20) out.push('MAYA', 'Now.', '', 'DEV ^', 'Now.', '');
    if (s === 40) out.push('/* An older version of this beat:', 'they argue on the stairs. */', '');
    if (random() < 0.3) out.push(pick(TRANSITIONS), '');
  }

  out.push('> THE END <', '');
  return out.join('\n');
}
