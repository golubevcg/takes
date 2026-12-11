# File format

A project is a folder:

```
Low Tide/
  takes.json
  episodes/
    101-pilot.takes
    101-pilot.fountain
    101-pilot.branches/
      alt-ending.takes
      alt-ending.fountain
  notes/
    characters.takes
    characters.md
  .takes/
    cache.json
```

| File                 | What it is                                                           |
| -------------------- | -------------------------------------------------------------------- |
| `takes.json`         | The manifest: what the project contains, in order                    |
| `*.takes`            | A document (a script, a branch or a note) with its whole history     |
| `*.fountain`, `*.md` | Readable copies, rewritten on every save and never read back         |
| `.takes/cache.json`  | Page counts and names for the sidebar. It is rebuilt if it's missing |

Documents are created when they are first opened, so a new series contains only what was used. A file keeps the name it was created with, even if the episode is renamed later. If a name is taken, the new file gets `-2`.

## The manifest

`takes.json` is plain JSON. Types and functions are in [`src/project/manifest.ts`](https://github.com/golubevcg/takes/blob/main/src/project/manifest.ts).

```json
{
  "format": 1,
  "id": "k3v9x0q2m7ab",
  "kind": "series",
  "title": "Low Tide",
  "items": [
    {
      "id": "p8d1…",
      "kind": "season",
      "title": "Season 1",
      "children": [
        {
          "id": "w2c7…",
          "kind": "episode",
          "number": "101",
          "title": "Pilot",
          "file": "episodes/101-pilot.takes",
          "branches": [
            {
              "id": "h5n0…",
              "name": "alt-ending",
              "file": "episodes/101-pilot.branches/alt-ending.takes",
              "from": { "branch": null, "version": "…" },
              "createdAt": 1765036800000
            }
          ]
        }
      ]
    },
    {
      "id": "t6r4…",
      "kind": "note",
      "role": "characters",
      "title": "Characters",
      "file": "notes/characters.takes"
    }
  ],
  "trash": []
}
```

- `kind` is `script` or `series`. A single script has one episode at the top level.
- Items are a `season`, `folder`, `episode` or `note`.
- Paths are relative to the project folder and use `/`. A path that leads outside the folder is refused.
- `branches` leaves out main, which is the episode's own file.
- `trash` holds deleted items with the place they came from. Their files stay on disk.

## Documents

A `.takes` file is a [Loro](https://loro.dev) snapshot: the current state and every operation that led to it. `LoroDoc.import` reads it. Scripts and notes share one layout, described in [`blockStore.ts`](https://github.com/golubevcg/takes/blob/main/src/document/blockStore.ts):

| Container    | Type                 | Contents                                                                                                               |
| ------------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `meta`       | Map                  | `formatVersion`, `id`, `kind` (only for notes). Scripts add the title page, settings and the name of the imported file |
| `elements`   | Movable list of maps | Each element's `id`, `type`, `text` (with bold, italic and underline) and a few optional fields                        |
| `snapshots`  | Map                  | Each snapshot's name, draft number, version, time and branch                                                           |
| `storylines` | Movable list of maps | Scripts: each storyline's name, description and colour                                                                 |
| `ideas`      | Movable list of maps | Scripts: ideas that have no place yet                                                                                  |

A snapshot points at a version of the document. It doesn't copy anything.

Some commits carry a message that marks an exact version: `create`, `import:<file name>` and `snapshot`. Writing sessions aren't stored. They are found from the times of the edits: a pause of 30 minutes or more ends a session.

### Where the timeline lives

Everything with a place on the timeline is in the script's own list, so it moves, undoes and merges with the script:

| On the timeline      | In the script                                                          |
| -------------------- | ---------------------------------------------------------------------- |
| A scene              | A scene heading and everything up to the next heading, card or section |
| Its storyline, title | Fields of the heading                                                  |
| Its summary          | A synopsis right after the heading (Fountain's `= …`)                  |
| A card               | A comment of kind `card`, where the scene will go                      |
| An act               | A section of depth 1 (Fountain's `# Act One`)                          |

## Versions

`format` in `takes.json` and `formatVersion` in a document are both 1. Takes refuses a file with a higher number and asks the writer to update, rather than risk damaging it. Raise the number when an older Takes couldn't read the result safely. A new optional field doesn't need that.

## In Fountain

Takes writes standard [Fountain](https://fountain.io/syntax) that reads back to the same script. Two things are its own:

- A planned card is written as a note, `[[Card: Night dive — Maya goes down to the wreck.]]`, and read back as a card. Other apps show it as a note.
- Shots and general text have no Fountain form and are written as action.

Storylines, ideas and history have no place in Fountain and are left out.
