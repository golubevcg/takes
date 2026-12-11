# Writing

On a Mac, use <kbd>⌘</kbd> wherever this guide says <kbd>Ctrl</kbd>.

## Enter and Tab

Two keys do most of the formatting. <kbd>Enter</kbd> finishes a line and starts the one that usually comes next. <kbd>Tab</kbd> changes the line you're on.

| You're writing | <kbd>Enter</kbd> starts | <kbd>Tab</kbd> changes it to |
| -------------- | ----------------------- | ---------------------------- |
| Scene heading  | Action                  |                              |
| Action         | Action                  | Character                    |
| Character      | Dialogue                | Transition                   |
| Parenthetical  | Dialogue                |                              |
| Dialogue       | Action                  | Parenthetical                |
| Transition     | Scene heading           |                              |

- <kbd>Shift</kbd>+<kbd>Tab</kbd> undoes a <kbd>Tab</kbd>.
- <kbd>Shift</kbd>+<kbd>Enter</kbd> breaks the line without starting a new one of another type.
- <kbd>Enter</kbd> on an empty line turns it into action.

To pick a type yourself, use the letters on the toolbar beside the page, or <kbd>Ctrl</kbd>+<kbd>1</kbd> to <kbd>6</kbd>. They follow the toolbar's order: scene heading, action, character, parenthetical, dialogue, transition.

## What Takes does as you type

- **Scene headings.** Start a line with `INT.`, `EXT.`, `EST.`, `INT./EXT.` or `I/E` and it becomes a scene heading.
- **Transitions.** Type `cut to:`, `fade out.` or another common transition and press <kbd>Enter</kbd>.
- **Capitals.** Scene headings, character names and transitions are put in capitals for you.
- **Parentheticals.** Type `(` at the start of a line of dialogue.
- **Suggestions.** Takes offers character names, locations and times of day already in your script. <kbd>↑</kbd> and <kbd>↓</kbd> choose, <kbd>Enter</kbd> accepts and moves on, <kbd>Tab</kbd> accepts and stays, <kbd>Esc</kbd> closes the list.

## Two people speaking at once

Write the speeches one after the other, then type `^` at the end of the **second** character's name. They move side by side, on screen and in the PDF. Type `^` there again to undo it.

## Pages

The page on screen is the page that prints: US Letter, 12-point Courier Prime and standard margins. Takes follows the usual rules for page breaks:

- A scene heading is never left alone at the bottom of a page.
- A character's name always stays with at least some of what they say.
- A speech that runs over the page is split at the end of a sentence, with `(MORE)` and `(CONT'D)`.

Russian and other Cyrillic text, and Greek, use matching fonts that keep the same spacing.

## Find and replace

Press <kbd>Ctrl</kbd>+<kbd>F</kbd>. Matches are highlighted as you type. <kbd>Enter</kbd> goes to the next one and <kbd>Shift</kbd>+<kbd>Enter</kbd> to the one before.

The arrow at the left of the bar opens **Replace**. **Replace all** counts as one change, so one Undo takes it all back.

![The Find bar at the top right of the page, with every match highlighted](../images/find.png)

## Focus mode

Press <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> and everything but the page goes away. The speech or paragraph you're on stays dark and the rest fades. The line you're writing stays in the middle of the screen, which you can turn off at the bottom. <kbd>Esc</kbd> brings everything back.

![Focus mode: only the page, with the current speech dark and the rest faded](../images/focus.png)

## Marks in the margin

Small marks in the left margin are things that don't print: notes, scene summaries, act breaks and planned scenes. They come from an imported file or from the [timeline](./timeline.md).

## Title page

> [!NOTE]
> Takes can't edit a title page yet. It keeps and prints the title page of a script you import.

To give a script a title page:

1. [Export it as Fountain](./import-export.md#export).
2. Open the exported file in any text editor and add lines like these at the very top, with an empty line after them:

   ```
   Title: Low Tide
   Credit: Written by
   Author: Your Name
   Draft date: 6 December 2026
   Contact: you@example.com
   ```

3. Import the file. This makes a new project, with a new history, so it's best done before you start writing or just before you send the script out.
