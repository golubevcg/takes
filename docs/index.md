---
layout: home
title: Takes
titleTemplate: A calm screenwriting app
hero:
  name: Takes
  text: Write the script. Keep every take.
  tagline: A free screenwriting app with branches. Write another version of any scene without losing the one you have. For Windows, macOS and Linux.
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Download
      link: https://github.com/golubevcg/takes/releases/latest
    - theme: alt
      text: View on GitHub
      link: https://github.com/golubevcg/takes
markdownStyles: false
more:
  - title: Every version is kept
    details: Takes saves each change as you type. Name a version, compare two, or bring one scene back.
    link: /guide/history
  - title: A series in one place
    details: Seasons, episodes, characters, locations and notes live together in one project.
    link: /guide/projects
  - title: Open formats
    details: Your scripts are files on your computer. Import and export Fountain and Final Draft, and export PDF.
    link: /guide/import-export
---

<script setup>
import { VPFeatures } from 'vitepress/theme';
</script>

<div class="vp-doc tour">

<img class="light-only" src="./images/writing.png" loading="lazy" alt="A script page beside the project sidebar and the list of scenes">
<img class="dark-only" src="./images/writing-dark.png" loading="lazy" alt="A script page beside the project sidebar and the list of scenes">

## Try another ending

Start a branch and rewrite anything. Your script stays as it was. Compare the two versions, then bring back only the scenes you want. [How branches work](./guide/branches.md)

<img class="light-only" src="./images/branches.png" loading="lazy" alt="Two endings of the same scene compared on the page, with both branches drawn in the history beside it">
<img class="dark-only" src="./images/branches-dark.png" loading="lazy" alt="Two endings of the same scene compared on the page, with both branches drawn in the history beside it">

## See the whole story

Every scene, by storyline and act. Drag one and the script moves with it, or plan a scene as a card before you write it. [How the timeline works](./guide/timeline.md)

<img class="light-only" src="./images/timeline.png" loading="lazy" alt="The story timeline under a script page, with scenes as cards in three storylines">
<img class="dark-only" src="./images/timeline-dark.png" loading="lazy" alt="The story timeline under a script page, with scenes as cards in three storylines">

</div>

<VPFeatures class="more" :features="$frontmatter.more" />
