# Overture

An art deco browser for musical theatre cast recordings. Browse shows by where they played, genre, composer, decade, award, source material and setting. Each show page lists every recording found and who sings on each one, plus the cast of each production and its awards. Performer pages show which shows a person was in and whether they're on a recording of that show.

## How it works

The site in `site/` is static. A GitHub Action (`.github/workflows/refresh-data.yml`) collects the data and commits it, and Netlify redeploys on each commit.

| Step | Script | Source | What it gets |
|---|---|---|---|
| 1 | `scripts/01-wiki.mjs` | Wikipedia | Every page in the Broadway, West End and Off-Broadway musical categories (plus rock operas, concept musicals and song cycles). Parses infobox credits, cast tables for every production listed, award tables and categories (genre, source material, setting). Skips articles that haven't changed. |
| 2 | `scripts/02-mb.mjs` | MusicBrainz | All albums matching each show: Broadway, London, revival, tour, studio, concept, concert, film and international recordings. Lists everyone credited as a singer or performer. |
| 3 | `scripts/03-links.mjs` | Apple's catalog | Finds the exact Apple Music album by barcode (or by title). The site's Amazon button opens `album.link/<Apple URL>`, Songlink's public page for that exact album, which has an Amazon Music button. |
| 4 | `scripts/04-build.mjs` | — | Writes `site/data/`: an index, one file per show and one per performer. |

The first full run takes several hours because MusicBrainz allows one request per second and Apple about 20 per minute. Each run stops after its time budget (5 hours by default) and saves its progress, and the daily schedule picks up where it left off. Once the catalog is complete, a daily run only rechecks articles that changed, searches each show again every 30 days, and retries missing links.

## Setup

1. **Netlify:** Add new site → Import an existing project → GitHub → choose `overture`. Netlify reads `netlify.toml` (publish folder `site`, nothing to build). Deploy.
2. **Amazon links:** Nothing to set up. Songlink retired its public API on July 31, 2026, so the Amazon button goes through Songlink's public album page instead, one extra tap. To make a button go straight to Amazon, pin the link in `data-src/overrides.json` (see below). If Songlink ever approves partner access, add the key as the `ODESLI_API_KEY` Actions secret and direct links fill in automatically.
3. **Run the data now:** GitHub → Actions → Refresh catalog data → Run workflow. Optional inputs:
   - `limit`: process only this many shows (good for a quick test).
   - `only`: process only shows whose title contains this text.
   - `hours`: time budget for the run.

## Fixing data by hand

`data-src/overrides.json`:

- `excludeRecordings`: MusicBrainz release-group ids wrongly matched to a show.
- `addRecordings`: `{ "show-slug": ["release-group id", ...] }` for albums the search missed.
- `amazon`: `{ "release-group id": "https://music.amazon.com/albums/..." }` to pin a link.
- `hideShows`: show slugs to drop.

`data-src/config.json` controls which Wikipedia categories are crawled and how awards are grouped.

## Local use

```
npm test                                   # parser tests
node test/make-sample.mjs && npm run build-data   # invented sample data (don't commit it)
npm run serve                              # open the site
node scripts/run-all.mjs --limit 10 --hours 0.5   # a small real run (needs network)
```

## Credits

- Show data: Wikipedia, CC BY-SA.
- Recordings and credits: MusicBrainz, CC0.
- Streaming links: Apple iTunes Search API; album.link pages by Songlink.
- Cover tiles are original decorative art. Real posters are linked on Wikipedia, not copied.
