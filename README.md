# Missing Song Vowels (MSSNG SNG VWLS): a daily song quiz

Every day you get 10 well-known UK hit songs with the vowels, spaces and punctuation removed (`BHMNRHPSDY`). Type the song title to move on, or skip it. Stuck? Ask for the artist: it shows as a 🟨 instead of a 🟩 on your score. Each song is timed, and at the end you see your score, the songs you missed, the time for each song and your total time.

It's the sister game of [Missing Movie Vowels](https://github.com/jim0thy/movie-missing-vowels), the film quiz, and works the same way.

## How it works

- **Static site.** Plain HTML, CSS and ES modules, with no build step and no server.
- **Same puzzle for everyone, like Wordle.** The songs depend only on the date, with no randomness per visitor, so everyone playing on the same day gets the same 10 songs in the same order. Puzzle #1 is the launch day, set as `LAUNCH` in `src/core.js`. Before launch the game plays a **preview** set instead, a different one each day, labelled "Preview" rather than a number. Previews only use songs that aren't in the first 14 puzzles, so playing early doesn't spoil launch day.
- **How each day's songs are picked.** Every puzzle is worked out in turn from puzzle #1:
  - Up to 2 slots go to **new releases** (this year or last) that haven't appeared yet, to keep it fresh.
  - The rest go to the songs that have gone **longest without appearing**, so every song comes round before any repeats.
  - Two songs by the **same artist**, featured artists included, never share a day.
- **New songs at 9pm** every evening, in the player's local time. (The puzzle dated tomorrow starts at 9pm tonight.) A countdown on the results screen shows when the next puzzle unlocks, and an open page loads the new puzzle on its own.
- **Answers.** Spaces count (`mr brightside`, not `mrbrightside`). Capitals, punctuation and accents don't matter, and `&` is read as `and`. A hyphen can be typed as nothing or as a space. British and American spellings both count (`true colours` for *True Colors*), but a song is shown the way its artist spelled it. Titles with a bracketed part also accept the title without it (*Satisfaction* for *(I Can't Get No) Satisfaction*).
- **The artist hint.** "Show the artist" reveals who sang it. The clock keeps running, and a song you then get right counts as 🟨 in the share grid.
- **Very short titles are left out.** A title needs at least 3 consonants: *Hello* (`HLL`) and *Toxic* (`TXC`) are in, *Halo* (`HL`) is too short to guess. Titles that are only digits (*1999*) are left out too.
- **Results.** Each song shows a green, yellow or white dot with the clue, the title (linking to the song's Last.fm page), the artist and year, its UK certification (for example "4× Platinum in the UK"), the time, links to search for it on Spotify, Apple Music and YouTube Music, and the single's cover on the right.
- **Share like Wordle.** The results screen copies `MSSNG SNG VWLS #12 7/10` (or `MSSNG SNG VWLS Rock & Indie #12 7/10` for a genre or decade game), then `⏱ 01:42.3` on the next line, with two rows of five 🟩 (correct), 🟨 (correct with the artist hint) and ⬜ (skipped) squares.
- **Progress is saved** in `localStorage`. A refresh resumes where you left off and doesn't reset the clock or hide a hint you've used, and a finished game shows its results until 9pm.

## Run locally

ES modules need to be served over HTTP, so opening the file directly won't work:

```sh
npm start          # serves on http://localhost:3000
# or: python3 -m http.server 3000
npm test
```

`npm test` checks the rules and the data, and needs nothing installed. `npm run test:browser` plays the real page in desktop Chrome, Android Chrome and iPhone Safari (once first: `npm install && npx playwright install`). The browser tests are in `e2e/`; they never touch the internet.

Both run on every pull request and every change to `main` (`.github/workflows/test.yml`). With Settings → Pages → Source set to "GitHub Actions", the site is only published if they pass.

## Song list

`src/songs.js` is built by `scripts/fetch-songs.mjs` and grows over time. The songs are chosen for the UK:

- **Certified hits:** songs whose Wikipedia article records a UK (BPI) **Gold or Platinum** single certification, plus every song in Wikipedia's two *List of Platinum singles in the United Kingdom* pages. Since 2014 UK certifications count streams as well as sales, so a certification is a measure of how much a song has been bought and played across every service, old songs included.
- **Fresh hits** (with a Last.fm key): songs that have been in Last.fm's UK weekly top 200 for 3 weeks or more, before they're certified.

Only songs released in **1970 or later** are used, with two exceptions: the Beatles and the Rolling Stones. Songs from 2010 on that are only Gold (not Platinum) also need their Wikipedia article to have been read at least 1,000 times in the last 60 days, a rough sign that people still know them. Older songs are left alone, because Wikipedia views are worldwide and UK hits of the 1990s and 2000s often score low; one that falls short is checked again a month later. When a Last.fm key is set, songs with fewer than 100,000 Last.fm listeners are also left out. Covers come from the [Cover Art Archive](https://coverartarchive.org/), found through [MusicBrainz](https://musicbrainz.org/), which also gives the release year when Wikipedia doesn't. When a title is shared by different songs, the best-certified one is used.

**The list is append-only.** Puzzles are dealt from it, so entries are never reordered or deleted. New songs are added at the end with an `added` puzzle number, which is two days ahead so no time zone is already playing that day. They can't appear before then, so past and current puzzles never change. To take a song out, give it `"retired": <puzzle number>`.

**New songs are added automatically.** `.github/workflows/add-new-songs.yml` runs every Monday. It adds songs that newly qualify, refreshes every song's certification, runs the tests, commits, and republishes the site. You can also run it by hand from the Actions tab. It can use:

- a repository secret called `LASTFM_KEY` (Settings → Secrets and variables → Actions → Secrets) holding a [Last.fm API key](https://www.last.fm/api/account/create), for listener counts and fresh hits. Without it, songs come from Wikipedia certifications only.
- a repository variable called `FETCH_CONTACT` (same page, Variables) with a contact URL or email address. Wikipedia and MusicBrainz ask scripts to identify themselves this way.

`data/cache.json` remembers what the script has already looked up (which Wikipedia articles it has read, page views for Gold songs, MusicBrainz matches, Last.fm listener counts and recent UK charts), so each weekly run only fetches what has changed.

To run the update locally:

```sh
npm run fetch-songs
# options: -- --min-units 400000 --min-year 1970 --min-views 1000 --views-from 2010 --min-listeners 100000 --chart-weeks 3
LASTFM_KEY=your_key npm run fetch-songs
```

Behind an HTTPS proxy, run with `NODE_USE_ENV_PROXY=1`. If Wikipedia rate-limits Node's requests, add `-- --curl` to make them with curl instead.

## Credits and terms

**This repo hosts facts only**: song titles, artists, years, UK certifications and IDs. Covers are never copied here. The page loads each cover straight from the Cover Art Archive's servers with an `<img>` tag, using the MusicBrainz ID stored in `src/songs.js`. Nothing from Wikipedia is kept except those facts, and no images, audio or page text are stored. `test/hosting.test.mjs` fails if an image, audio or video file is added to the repo, or if an unexpected field turns up in the song list or the cache.

- UK certifications from [Wikipedia](https://en.wikipedia.org/). Only facts (title, artist, certification, year) are taken from it.
- Song pages and listener counts from [Last.fm](https://www.last.fm/). Last.fm's [API terms](https://www.last.fm/api/tos) allow non-commercial use, ask for a "powered by AudioScrobbler" credit linking back to Last.fm, and ask that pages showing a track link to its Last.fm page, which is why titles link there.
- Release details from [MusicBrainz](https://musicbrainz.org/) (CC0) and covers from the [Cover Art Archive](https://coverartarchive.org/). Covers are the property of their owners.
- The listening links are ordinary search pages on Spotify, Apple Music and YouTube Music. No streaming service's API is used.

## Releasing changes

GitHub Pages lets browsers cache files for about 10 minutes. So that nobody gets an old page mixed with new scripts, every file is loaded with a `?v=<version>` taken from the files' contents. After changing any site file, run:

```sh
npm run stamp
```

`npm test` fails if you forget. If a browser still has an old copy of the page, `src/main.js` notices the version mismatch and reloads once.

## Deploy

Any static host will do. For GitHub Pages, set Settings → Pages → Source to "GitHub Actions"; `.github/workflows/test.yml` then publishes `main` whenever its tests pass.
