# Getting started

Takes is a screenwriting app for Windows, macOS and Linux. It works offline, needs no account, and keeps your scripts as files on your computer.

## Install

Download the newest version from the [releases page](https://github.com/golubevcg/takes/releases/latest).

| System                                    | File to download                                  |
| ----------------------------------------- | ------------------------------------------------- |
| Windows 10 or 11                          | `Takes_…_x64-setup.exe`                           |
| macOS 13.3 or later                       | `Takes_…_universal.dmg` (Apple silicon and Intel) |
| Ubuntu 24.04 or later, Debian 13 or later | `Takes_…_amd64.deb`                               |
| Other recent Linux systems                | `Takes_…_amd64.AppImage`                          |

Takes isn't signed with a paid certificate yet, so Windows and macOS warn you the first time you open it.

**Windows.** If you see "Windows protected your PC", choose **More info**, then **Run anyway**.

**macOS.** Open the `.dmg` and drag Takes to Applications. If macOS says it can't check the app, choose **Done**. Then go to **System Settings → Privacy & Security**, scroll down to the message about Takes and choose **Open Anyway**. You only need to do this once.

**Linux.** Install the `.deb` with `sudo apt install ./Takes_…_amd64.deb`. For the AppImage, make the file executable (`chmod +x`) and run it.

> [!NOTE]
> The macOS and Linux versions are new and have had less testing than the Windows one. Please [report what doesn't work](https://github.com/golubevcg/takes/issues).

## Write your first scene

1. Choose **New script** on the start screen.
2. Type `int. kitchen - night`. Takes sees a scene heading and puts it in capitals.
3. Press <kbd>Enter</kbd> and describe what we see.
4. Press <kbd>Enter</kbd> for a new line, then <kbd>Tab</kbd> for a character's name. Type the name.
5. Press <kbd>Enter</kbd> and write what they say.

The status bar at the bottom always shows what you are writing, and what <kbd>Enter</kbd> and <kbd>Tab</kbd> will do next. [Writing](./writing.md) has the whole pattern.

![A script page with the project sidebar on the left and the toolbar beside the page](../images/writing.png)

## Save your project

Takes saves as you type, so there is nothing to remember. A new script is kept safe in the app's own folder until you give it a name.

To choose where it lives, press <kbd>Ctrl</kbd>+<kbd>S</kbd> (<kbd>⌘</kbd>+<kbd>S</kbd> on a Mac). Takes makes a folder there for the project and goes on saving into it.

## Bring in a script you already have

Choose **Import script…** on the start screen. Takes reads Fountain (`.fountain`) and Final Draft (`.fdx`) files. Your original file isn't changed. See [Import and export](./import-export.md).

## Where things are

- **Left:** the project sidebar, with your episodes, notes and scenes.
- **Beside the page:** the toolbar. Its letters change the type of the line you're on. Its icons open the scene list, the timeline, History and notes.
- **Top right:** the branch you're on, how the script stands against its last snapshot, light or dark, Find, and Focus mode.
- **Bottom:** the page count (click it for a word count), the scene, the type of line, and Preferences at the far right.

Press <kbd>Ctrl</kbd>+<kbd>O</kbd> at any time to open another project or start a new one. All the keys are in [Keyboard shortcuts](./shortcuts.md).
