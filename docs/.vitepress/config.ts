import { defineConfig } from 'vitepress';

const REPO = 'https://github.com/golubevcg/takes';

export default defineConfig({
  title: 'Takes',
  description: 'A calm, open-source screenwriting app for Windows, macOS and Linux.',
  lang: 'en',
  // GitHub Pages serves the site from golubevcg.github.io/takes.
  base: '/takes/',
  cleanUrls: true,
  lastUpdated: true,
  head: [['link', { rel: 'icon', type: 'image/svg+xml', href: '/takes/icon.svg' }]],
  themeConfig: {
    logo: '/icon.svg',
    nav: [
      { text: 'Guide', link: '/guide/getting-started', activeMatch: '/guide/' },
      { text: 'Developers', link: '/dev/', activeMatch: '/dev/' },
      { text: 'Download', link: `${REPO}/releases/latest` },
    ],
    sidebar: {
      '/guide/': [
        {
          text: 'Start here',
          items: [
            { text: 'Getting started', link: '/guide/getting-started' },
            { text: 'Writing', link: '/guide/writing' },
            { text: 'Keyboard shortcuts', link: '/guide/shortcuts' },
          ],
        },
        {
          text: 'Work on the story',
          items: [
            { text: 'The story timeline', link: '/guide/timeline' },
            { text: 'History and snapshots', link: '/guide/history' },
            { text: 'Branches', link: '/guide/branches' },
          ],
        },
        {
          text: 'Your files',
          items: [
            { text: 'Projects, series and notes', link: '/guide/projects' },
            { text: 'Import and export', link: '/guide/import-export' },
            { text: 'Preferences', link: '/guide/preferences' },
            { text: 'Troubleshooting', link: '/guide/troubleshooting' },
          ],
        },
      ],
      '/dev/': [
        {
          text: 'Developers',
          items: [
            { text: 'Developing Takes', link: '/dev/' },
            { text: 'Architecture', link: '/dev/architecture' },
            { text: 'File format', link: '/dev/file-format' },
            { text: 'Pagination', link: '/dev/pagination' },
            { text: 'Releasing', link: '/dev/releasing' },
          ],
        },
      ],
    },
    outline: [2, 3],
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: REPO }],
    editLink: { pattern: `${REPO}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
    footer: { message: 'Released under the MIT licence.' },
  },
});
