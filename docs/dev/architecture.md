# Architecture

## The main idea

A script is a flat list of elements. Everything else is worked out from that list: the pages, the scenes in the sidebar, the blocks on the timeline, the comparison of two versions, the PDF. There is no second copy to keep in step.

```
   ProseMirror editor  ──edits──▶  document store (Loro)  ──▶  .takes file
          │                              │
          │ elements                     │ any version, past or present
          ▼                              ▼
     pagination                    compare, restore, merge
     ├─▶ pages on screen
     └─▶ PDF
```

- **The editor** holds the script being edited and the undo history of this window.
- **The store** holds the same script with its permanent history. After each change the editor passes it only the elements that changed.
- **Pagination** turns elements into pages. The screen and the PDF both draw its result, so they always agree.

## Folders

```
src/
  app/          Puts the app together: the open project, the script and note windows,
                launch, the macOS menu's commands, development helpers
  screenplay/   Screenplay rules, as pure functions
    elements.ts     element types, and what Enter and Tab do
    model.ts        the script as plain data
    pagination/     line wrapping and page breaks
    fountain/       Fountain import and export
    fdx/            Final Draft import and export
    autocomplete.ts names, locations and times taken from the script
    diff.ts         comparing two versions, scene by scene
    merge.ts        bringing one branch into another
  document/     Scripts and notes with their history, and autosave
  project/      Project folders: takes.json and the open project
  files/        The disk: Rust commands in the app, localStorage in a browser
  export/       PDF writing, and exporting to every format
  editor/       The ProseMirror script editor
  notes/        The notes editor
  timeline/     The story timeline (model.ts has the layout, without interface code)
  history/      History, comparing, merging, and their dialogs
  sidebar/      The project tree and the scene list
  shell/        Title bar, toolbar, status bar, Find, Preferences, shortcuts, zoom
  start/        The start screen
  theme/        Light and dark
  styles/       Design tokens and base styles
  fonts/        Courier Prime and its companions, for the page and the PDF
src-tauri/      The Rust side
e2e/            UI tests
docs/           This site
```

`screenplay`, `document` and `project` don't import React or touch the page.

## The editor

ProseMirror is the editing surface, with one node type for each element type and one for non-printing comments.

**The browser never wraps script text.** The style is `white-space: pre`, and every line break, page break, `(MORE)` and `(CONT'D)` comes from pagination as a ProseMirror decoration. That is how the screen matches the page count exactly, in every browser engine. Lines are exactly 16 px high, and the sheets of paper are drawn behind the text.

Rebuilding every decoration on each keystroke was too slow (about 35 ms on 100 pages). Decorations are now mapped through each change and rebuilt only for elements whose layout changed, which takes 5 to 8 ms. A test makes 150 random edits and checks that the result equals a full rebuild.

## The document store

`DocumentStore` in `src/document/store.ts` is the only way to a script and its history. It takes and returns plain data, so [Loro](https://loro.dev) could be replaced, or moved to the Rust side, without changing the interface.

- **Every edit is kept** as a Loro operation. Typing costs about 0.07 ms per keystroke, because only the changed elements are compared.
- **Elements keep their id** when they are edited or moved. A scene's id is its heading's id. Comparing, restoring and merging all match by id, not by text.
- **Undo** belongs to ProseMirror and lasts as long as the window is open. Loro's history is the permanent record.
- **Restoring** is an ordinary edit that touches only what differs, so it can be undone and never rewrites history.

A branch is a fork of the Loro document, in its own file. Merging compares three versions of each scene: the one both branches last shared, and the latest on each side. Only scenes changed on both sides need a decision.

## The Rust side

| File          | What it does                                                            |
| ------------- | ----------------------------------------------------------------------- |
| `lib.rs`      | Starts the app and lists its commands                                   |
| `files.rs`    | Reads and writes files. Saving writes a temporary file, then renames it |
| `projects.rs` | Project folders, unsaved projects, recent projects, and the dialogs     |
| `scope.rs`    | Which folders the interface may use                                     |
| `menu.rs`     | The macOS menu bar                                                      |

**File access is limited.** The interface can only reach the unsaved projects folder and what the writer chose in a system dialog, now or earlier. `scope.rs` checks the path in every file command. This holds even if something unexpected ran in the web view, and production builds have a strict content security policy as well.

**The menu bar does no work of its own.** Choosing an item sends its id to the interface, which runs the same code as the keyboard shortcut.

## The window on each system

|                | Title bar                                                                           |
| -------------- | ----------------------------------------------------------------------------------- |
| Windows        | No system frame. The app draws its own title bar and buttons (`WindowControls.tsx`) |
| macOS          | The system's buttons sit over the app's title bar. There is a menu bar              |
| Linux, browser | The system's own frame, with the app's title bar below it                           |

The differences are in `tauri.windows.conf.json`, `tauri.macos.conf.json` and `src/shell/platform.ts`.

## Decisions worth knowing

- **Dragging uses pointer events**, not HTML drag and drop, which WebView2 doesn't pass to the page reliably inside Tauri.
- **Loro's browser build** is chosen in `vite.config.ts`. Its default build needs a kind of WebAssembly import that Vite doesn't support. Unit tests use its Node build.
- **Fonts are embedded in the PDF by our own code** (`truetype.ts`, about 150 lines), which saves a dependency on fontkit. `.fdx` files are read and written by a small XML parser of our own for the same reason, which also lets the tests run without a browser.
- **TypeScript stays on 6.0** until `typescript-eslint` supports 7.
- **Shortcuts use the physical key** when the keyboard layout has no Latin letters, so <kbd>Ctrl</kbd>+<kbd>S</kbd> works on a Russian layout.
- **Storylines belong to each episode.** Sharing them across a series needs a document that all episodes share, which fits better with syncing between writers later.
- **Nothing is deleted for good.** Deleted items keep their files. Emptying the bin can come with syncing, when it's clear what another writer still needs.
