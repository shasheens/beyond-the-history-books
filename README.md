# Beyond the History Books

An English-language website of true history, remarkable-people and mystery stories.

- Built with [Astro](https://astro.build), published on GitHub Pages.
- A new article is written, checked and published automatically every day (`.github/workflows/daily.yml`).
- Every article must pass the quality gate in `scripts/seo-gate.mjs` (length, title and description, headings, sources, originality, readability) before it is saved. Articles that fail are never published.

## Settings
- Site name, address and AdSense id: `src/site.config.mjs`
- Daily writer secrets (Settings > Secrets and variables > Actions): `GEMINI_API_KEY`, `GROQ_API_KEY` (and optionally `ANTHROPIC_API_KEY`). Tried in that order; set `LLM_PROVIDERS` / `GEMINI_MODEL` / `GROQ_MODEL` to change.
- Illustrations when no free-licence photo exists: `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN` (Workers AI). Labelled as AI illustrations.
- Each article is also fact-checked against its source text by a second pass before it is saved.
- Settings > Pages > Source must be "GitHub Actions".

## Commands
`npm run dev` · `npm run build` · `npm run check` · `npm run publish-article`
