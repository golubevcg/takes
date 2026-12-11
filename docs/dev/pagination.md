# Pagination

`paginate()` in [`src/screenplay/pagination`](https://github.com/golubevcg/takes/tree/main/src/screenplay/pagination) turns a script's elements into pages. It is a pure function: the same elements and settings always give the same pages. The screen and the PDF both draw its result.

## The page

US Letter with margins of 1 in, and 1.5 in on the left. Courier at 12 pt prints 10 characters to the inch and 6 lines to the inch, so a page holds **54 lines of 60 characters**. All the measurements are in characters and lines.

| Element       |    Starts at column | Width | Blank lines before |
| ------------- | ------------------: | ----: | -----------------: |
| Scene heading |                   0 |    60 |             2 or 1 |
| Action        |                   0 |    60 |                  1 |
| Character     |                  22 |    33 |                  1 |
| Parenthetical |                  16 |    20 |                  0 |
| Dialogue      |                  10 |    35 |                  0 |
| Transition    | right-aligned to 60 |    20 |                  1 |

Lines break at spaces, or after a hyphen or dash. A word longer than the line is cut.

## Page breaks

- Blank lines before an element are dropped at the top of a page.
- A scene heading or shot is never the last thing on a page.
- A character's name is never alone at the bottom of a page.
- A parenthetical is never split, and never ends a page.
- Dialogue and action split only at the end of a sentence, with at least two lines on each side. A split speech ends with `(MORE)` and goes on under the name with `(CONT'D)`.
- An element taller than a page is cut at a line.
- A forced page break (`===` in Fountain) always starts a page.

## Dual dialogue

Two speeches print in columns 28 characters wide, the second starting at column 31. The pair is as tall as its taller speech and is never split: if it doesn't fit, both move to the next page. A pair taller than a page prints one speech after the other.

Final Draft and Fade In use similar columns, but not the same ones. There is no single standard.

## Speed

The whole script is paginated again on every change, which takes about 3 ms for 100 pages because wrapped lines are cached. Paginating only from the edited scene would be faster, but harder to get right. It might be worth it for scripts of 300 pages or more.

## Accuracy

Every rule has tests with pages worked out by hand. The page count hasn't been compared with Final Draft's yet. If you have Final Draft, that would be a great help:

1. Run `npm run dev` and open `http://localhost:1420/?sample` for a script of about 100 pages.
2. Right-click the script in the sidebar and choose **Export as Final Draft…**.
3. Open the file in Final Draft and note the page count, and which scene starts pages 10, 50 and 100.
4. Open an issue with what you found. The aim is to be within one page.

## Fonts

Courier Prime covers Latin text. For the characters it lacks, both the screen and the PDF use Courier Prime Cyrillic, then Cousine (Greek and more). All of them are exactly 10 characters to the inch, so they never change the layout.

The fonts are TrueType files in `src/fonts`. `src/export/truetype.ts` reads them for the PDF, which embeds each style it uses, and lets people search and copy the text. To add support for more scripts, add a font with the same width to `FAMILIES` in `exporter.ts`, to `fonts.css` and to `--font-script` in `tokens.css`, in the same order.
