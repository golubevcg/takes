# Import and export

## Import

Press <kbd>Ctrl</kbd>+<kbd>O</kbd> and choose **Import script…**. Each import makes a new project, and your original file isn't changed.

| Format                                        | What comes in                                                                                  |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [Fountain](https://fountain.io) (`.fountain`) | Everything, including the title page, notes, sections and synopses                             |
| Final Draft (`.fdx`)                          | The script, title page, emphasis, scene numbers, dual dialogue, and scene titles and summaries |
| Takes (`.takes`)                              | A script from another Takes project, with its history                                          |

## Export

| To make a…  | Do this                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------- |
| PDF         | Press <kbd>Ctrl</kbd>+<kbd>P</kbd>, or right-click the episode in the sidebar: **Export as PDF…** |
| Fountain    | Right-click the episode: **Export as Fountain…**                                                  |
| Final Draft | Right-click the episode: **Export as Final Draft…**                                               |

On a Mac they are also in the menu bar, under **File → Export**.

The open script is exported as it is now, on the branch you're on. Other episodes are exported from main.

## What each format keeps

|                                     |                         PDF                          |              Fountain              |            Final Draft             |
| ----------------------------------- | :--------------------------------------------------: | :--------------------------------: | :--------------------------------: |
| Script text and emphasis            |                         Yes                          |                Yes                 |                Yes                 |
| Title page                          |                         Yes                          |                Yes                 |                Yes                 |
| Dual dialogue                       |                         Yes                          |                Yes                 |                Yes                 |
| Scene numbers                       | Yes, if turned on in [Preferences](./preferences.md) | Only numbers from an imported file | Only numbers from an imported file |
| Scene summaries                     |                          No                          |                Yes                 |                Yes                 |
| Notes, act breaks and planned cards |                          No                          |                Yes                 |                 No                 |
| Storylines and ideas                |                          No                          |                 No                 |                 No                 |
| History and branches                |                          No                          |                 No                 |                 No                 |

## PDF

The PDF has the same pages as the screen, with page numbers from page 2. If the script has a [title page](./writing.md#title-page), it prints first, without a number.

Chinese, Japanese and Korean text isn't supported in the PDF yet. Those characters print as empty boxes.

## Final Draft

Takes' `.fdx` files have been checked by reading them back into Takes, but not in Final Draft itself. Page counts may also differ a little between the two apps. If something looks wrong, please [open an issue](https://github.com/golubevcg/takes/issues).
