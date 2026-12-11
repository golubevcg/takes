<div align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="" width="96" height="96">
  <h1>Takes</h1>
  <p><b>A calm screenwriting app with branches.</b><br>Write another version of any scene without losing the one you have.</p>
  <p>Free and open source, for Windows, macOS and Linux.</p>
  <p>
    <a href="https://github.com/golubevcg/takes/releases/latest"><b>Download</b></a> ·
    <a href="https://golubevcg.github.io/takes/">User guide</a> ·
    <a href="https://golubevcg.github.io/takes/dev/">Developer docs</a>
  </p>
</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/writing-dark.png">
  <img src="docs/images/writing.png" alt="Takes showing a script page beside the project sidebar and the list of scenes">
</picture>

## Branches: try another ending

Start a [branch](docs/guide/branches.md) and rewrite anything. Your script stays as it was. Compare the two versions, then bring back only the scenes you want.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/branches-dark.png">
  <img src="docs/images/branches.png" alt="Two endings of the same scene compared on the page, with both branches drawn in the history beside it">
</picture>

## Timeline: see the whole story

The [timeline](docs/guide/timeline.md) shows every scene by storyline and act. Drag one and the script moves with it, or plan a scene as a card before you write it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/timeline-dark.png">
  <img src="docs/images/timeline.png" alt="The story timeline under a script page, with scenes as cards in three storylines">
</picture>

## What else it does

- **Formats as you write.** <kbd>Enter</kbd> and <kbd>Tab</kbd> move between action, characters and dialogue. Scene headings and names are suggested and capitalised.
- **Shows real pages.** US Letter, standard margins, proper page breaks. The PDF has the same pages as the screen.
- **Keeps every version.** Each change is saved with its [history](docs/guide/history.md). Compare any two versions and bring back one scene or all of it.
- **Holds a whole series.** Episodes, characters, locations and notes live in [one project](docs/guide/projects.md).
- **Uses open formats.** [Import and export](docs/guide/import-export.md) Fountain and Final Draft. Every script has a readable copy beside it.

There is no account and no cloud. Your scripts are files on your computer.

## Install

Download the file for your system from the [latest release](https://github.com/golubevcg/takes/releases/latest): `.exe` for Windows, `.dmg` for macOS, `.deb` or `.AppImage` for Linux.

Takes isn't signed with a paid certificate yet, so Windows and macOS warn you the first time. [Getting started](docs/guide/getting-started.md#install) shows how to open it.

Version 1.0 can't edit title pages yet (it keeps imported ones), and the macOS and Linux versions have had less testing than the Windows one. Please [report problems](https://github.com/golubevcg/takes/issues).

## Build it yourself

You need Node.js 22 or later, [Rust](https://rustup.rs), and Tauri's [system packages](https://v2.tauri.app/start/prerequisites/).

```sh
git clone https://github.com/golubevcg/takes.git
cd takes
npm install
npm run app        # run the app
npm run ci         # run every check
npx tauri build    # make installers for your system
```

[Developing Takes](docs/dev/index.md) explains the rest, including how to contribute. The documentation is in [`docs/`](docs/) as plain Markdown, and is published at [golubevcg.github.io/takes](https://golubevcg.github.io/takes/).

## Licence

[MIT](LICENSE). The bundled fonts have their own licence, the SIL Open Font License: [Courier Prime](https://quoteunquoteapps.com/courierprime/), [its Cyrillic version](https://github.com/story-apps/starc), [Cousine](https://github.com/google/fonts/tree/main/ofl/cousine) and [Inter](https://rsms.me/inter/). The licence texts are in [`src/fonts`](src/fonts).
