# Beyond the History Books

An English-language website of true history, remarkable-people and mystery stories.

- Built with [Astro](https://astro.build), published on GitHub Pages.
- A new article is written, checked and published automatically every day (`.github/workflows/daily.yml`).
- Every article must pass the quality gate in `scripts/seo-gate.mjs` (length, title and description, headings, sources, originality, readability) before it is saved. Articles that fail are never published.

## Settings
- Site name, address and AdSense id: `src/site.config.mjs`
- Needs the repository secret `ANTHROPIC_API_KEY` for the daily writer.
- Settings > Pages > Source must be "GitHub Actions".

## Commands
`npm run dev` · `npm run build` · `npm run check` · `npm run publish-article`
