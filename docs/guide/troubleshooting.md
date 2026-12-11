# Troubleshooting

## Windows or macOS won't open the app

Takes isn't signed with a paid certificate yet, so both systems warn you the first time. [Install](./getting-started.md#install) explains how to open it. Only download Takes from its [releases page](https://github.com/golubevcg/takes/releases).

## The title bar says "Couldn't save"

Takes can't write to the project's folder. The disk may be full, the folder may be read-only, or a sync app may be holding the file.

Your text is still in the window. Fix the cause and type something: Takes tries again after every change. To save somewhere else straight away, press <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>.

## I deleted something by mistake

- **Just now:** press <kbd>Ctrl</kbd>+<kbd>Z</kbd>.
- **Earlier:** open [History](./history.md), click a point before it happened, and choose **Restore this scene**.
- **An episode, note or branch:** look under **Deleted** at the bottom of the sidebar.

## I can't find a script I never saved

If it was the last script you had open, it opens by itself. If not, choose **Open project…** on the start screen and look in this folder:

| System  | Folder                                                             |
| ------- | ------------------------------------------------------------------ |
| Windows | `%APPDATA%\io.github.golubevcg.takes\untitled`                     |
| macOS   | `~/Library/Application Support/io.github.golubevcg.takes/untitled` |
| Linux   | `~/.local/share/io.github.golubevcg.takes/untitled`                |

Each project there is a folder. To see which is which, open the `.fountain` file in its `episodes` folder with any text editor.

## "This project was saved by a newer version of Takes"

Install the [latest release](https://github.com/golubevcg/takes/releases/latest) and open the project again.

## My page count differs from Final Draft's

Small differences are normal, because each app breaks pages a little differently. Check [Preferences](./preferences.md) first: one blank line before scene headings instead of two can change the count by several pages.

## Linux: the window stays blank

Some graphics drivers don't work well with the web view Takes uses. Start Takes from a terminal like this:

```sh
WEBKIT_DISABLE_DMABUF_RENDERER=1 takes
```

## Something else

[Open an issue](https://github.com/golubevcg/takes/issues) and say which system you use, which version of Takes, and what you did just before. Issues are public, so please don't attach a script you want to keep private.
