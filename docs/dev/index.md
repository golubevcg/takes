# Developing Takes

Takes is a [Tauri 2](https://v2.tauri.app) app. The interface and all the screenwriting logic are TypeScript and React, built with Vite. A small Rust side owns the file system, the dialogs and the window.

## Set up

You need:

- Node.js 22 or later
- Rust (stable), from [rustup.rs](https://rustup.rs)
- Tauri's [system packages](https://v2.tauri.app/start/prerequisites/): the Visual Studio C++ Build Tools on Windows, the Xcode Command Line Tools on macOS, or WebKitGTK and its friends on Linux

```sh
git clone https://github.com/golubevcg/takes.git
cd takes
npm install
npm run app
```

The first run compiles the Rust side and takes a few minutes.

## Commands

| Command                    | What it does                                                 |
| -------------------------- | ------------------------------------------------------------ |
| `npm run app`              | The desktop app, with hot reload                             |
| `npm run dev`              | The interface alone, in a browser at `http://localhost:1420` |
| `npm run check`            | ESLint, Prettier, TypeScript and the unit tests              |
| `npm run check:rust`       | `cargo fmt`, `clippy` and `cargo test`                       |
| `npm run test:e2e`         | UI tests in Chromium and WebKit                              |
| `npm run ci`               | All of the checks above                                      |
| `npm run format`           | Formats everything with Prettier                             |
| `npm run docs`             | This site, with hot reload                                   |
| `npm run docs:build`       | Builds the site and checks its links                         |
| `npm run docs:screenshots` | Retakes the screenshots in `docs/images`                     |
| `npx tauri build`          | Installers for the system you're on                          |

Before the first UI test run: `npx playwright install chromium webkit`.

## Working in the browser

`npm run dev` is the quickest way to work on the interface. Most things work there: files live on a small disk in `localStorage`, dialogs are the browser's, and exports download.

The first run opens a sample script of about 100 pages. After that, the last project reopens. The address can ask for something else:

| Address                    | Opens                                              |
| -------------------------- | -------------------------------------------------- |
| `/?empty`                  | A new, empty script                                |
| `/?sample`                 | A fresh copy of the sample                         |
| `/?window-controls=custom` | The Windows title bar (or `mac-overlay` for macOS) |

Development builds also have `window.__takes` ([dev.ts](https://github.com/golubevcg/takes/blob/main/src/app/dev.ts)), which loads Fountain text and reads the page layout. The UI tests use it. Production builds contain neither this nor the sample.

## Tests

- **Unit tests** (Vitest) sit beside the code they test. They cover everything that isn't interface: pagination, Fountain and Final Draft, the document store, merging, the project manifest.
- **UI tests** (Playwright) are in `e2e/`. They run the interface in Chromium, which is close to WebView2 on Windows, and in WebKit, which is close to the web view on macOS and Linux.
- **Rust tests** are in the Rust files. They cover paths, folders and the recent projects list.

Nothing drives the real window automatically, because Tauri's WebDriver support leaves out macOS. Check window behaviour, native dialogs and the Mac menu bar by hand.

On Windows you can attach Playwright to the real app. Start it with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` in the environment, then use `chromium.connectOverCDP('http://localhost:9222')`.

In WebKit, <kbd>Tab</kbd> skips buttons unless "Keyboard navigation" is on in macOS, so tests of the Tab order run only in Chromium.

## Conventions

- `src/screenplay`, `src/document` and `src/project` contain no interface code. Keep it that way: it's what makes them easy to test.
- Colours, sizes and fonts come from `src/styles/tokens.css`, in light and dark. `tokens.test.ts` checks the contrast of every pair.
- Everything must work from the keyboard.
- Dependencies are few on purpose. Open an issue before adding one.
- Comments say why, not what.

## Contributing a change

1. For anything larger than a fix, open an issue first so we can agree on the idea.
2. Work on a branch, with tests for what you changed.
3. Run `npm run ci`.
4. Open a pull request. CI runs the same checks on Linux, macOS and Windows.

If you change how something looks or works, update the guide in `docs/guide` too.

## When things go wrong

**Every unit test file fails with "Cannot read properties of undefined (reading 'config')"** on Windows. The terminal's folder has a lower-case drive letter (`c:\` instead of `C:\`), which VS Code's Git Bash does, and Vitest loads itself twice. Change to the folder again with a capital letter: `cd / && cd /c/path/to/takes`.

**The Tauri CLI finds "version mismatched Tauri packages".** The JavaScript and Rust sides must be on the same minor version. Update `@tauri-apps/api` and `@tauri-apps/cli` in `package.json` together with `tauri` in `src-tauri/Cargo.lock`.
