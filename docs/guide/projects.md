# Projects, series and notes

Everything you write belongs to a project. A project is an ordinary folder on your computer, so you can back it up, copy it, or keep it in a synced folder.

## A single script or a series

**New script** makes a project with one script. **New series** makes one with seasons and episodes.

You can change your mind later: add a second episode to a single script and it becomes a series, with both episodes in Season 1.

## The sidebar

Show or hide it with <kbd>Ctrl</kbd>+<kbd>\\</kbd>. The top half is your project. The bottom half lists the open script's scenes.

- **+** adds an episode, season, folder or note.
- **Right-click** an item to rename, export or delete it.
- **Drag** items to put them in order, or use <kbd>Alt</kbd> and the arrow keys.
- To change an episode's number, rename it with the number first: `102 · Undertow`.

The numbers beside Characters and Locations are how many different ones your episodes use.

### Scenes

Click a scene to go there. To move the whole scene in the script, drag it or press <kbd>Alt</kbd>+<kbd>↑</kbd> or <kbd>↓</kbd>. The small square shows its [storyline](./timeline.md#storylines).

### Deleted items

Deleted items go to **Deleted** at the bottom of the sidebar, where you can put them back. Their files stay in the project folder: Takes can't remove them for good yet.

## Notes

Each project starts with notes for characters, locations and research. A series also has a series bible. Add as many more as you like.

![A note with headings and lists](../images/notes.png)

At the start of a line, type one of these and then a space:

| Type       | To get          |
| ---------- | --------------- |
| `#`        | a heading       |
| `##`       | a subheading    |
| `-` or `*` | a bulleted list |
| `1.`       | a numbered list |

<kbd>Tab</kbd> and <kbd>Shift</kbd>+<kbd>Tab</kbd> move list items in and out.

## What's in the folder

```
Low Tide/
  takes.json                 the project's contents, in order
  episodes/
    101-pilot.takes          the script, with all its history
    101-pilot.fountain       a readable copy
    101-pilot.branches/      the script's other branches
  notes/
    characters.takes         the note, with all its history
    characters.md            a readable copy
  .takes/                    a cache, safe to delete
```

The `.fountain` and `.md` copies are rewritten every time Takes saves. Open them in any text editor, but don't edit them there: Takes doesn't read them back. To change a script outside Takes, [export it](./import-export.md) and import the result.

> [!IMPORTANT]
> Your history is in the `.takes` files. Back up the whole folder, not only the readable copies.

## Backups and synced folders

Takes has no online account and sends nothing anywhere, so backups are up to you. Keeping the project in a synced folder such as Dropbox, OneDrive or iCloud Drive is an easy way to do it.

Open a synced project on one computer at a time, and let it finish syncing before you open it on another. Takes doesn't notice files that change while the project is open.
