// Keep src/songs.js up to date.
//
// Where the songs come from:
//   * Wikipedia: every song article that records a UK (BPI) Gold or Platinum single
//     certification, plus the two "List of Platinum singles in the United Kingdom" pages.
//     A UK certification counts sales and streams across every service, so it's a good
//     measure of "songs most people in the UK would know".
//   * Last.fm (optional, needs LASTFM_KEY): listener counts, to drop songs few people
//     still play, and the UK weekly chart, to add fresh hits before they're certified.
//   * Wikipedia page views: how often a Gold song's article is read, to drop Gold songs
//     few people remember (Platinum songs and songs from before 2010 are always in). No key needed.
//   * MusicBrainz and the Cover Art Archive: the single's cover, and its release year when
//     Wikipedia doesn't give one.
//
// By default the script only ADDS songs. Existing entries are never removed or
// reordered, because the daily puzzles are dealt from this list: changing it would change
// puzzles people may already have played. Each new song gets an "added" puzzle number (two
// days ahead, so no time zone is already playing that day) and can't appear before then.
//
//   node scripts/fetch-songs.mjs [options]
//
// Options:
//   --rebuild           start the list from scratch (changes every puzzle; only before launch)
//   --available-from N  puzzle number new songs become available from (default: 2 days ahead)
//   --min-units N       lowest UK certification, in units (default 400000 = Gold)
//   --min-year N        earliest release year (default 1970; the Beatles and the Rolling Stones
//                       are the only exceptions)
//   --min-views N       lowest Wikipedia page views over the last 60 days for a song that's
//                       only Gold (default 1000; 0 turns the check off). A song below it is
//                       checked again a month later, so one that catches on can still join.
//   --views-from N      only songs released in year N or later get the views check (default
//                       2010). Wikipedia views are worldwide, so older UK hits score low.
//   --min-listeners N   lowest Last.fm listener count, when LASTFM_KEY is set (default 100000)
//   --chart-weeks N     weeks in the Last.fm UK chart before a fresh hit is added (default 3)
//   --limit N           only look up N new songs (for trying things out)
//   --curl              make requests with curl instead of Node's fetch
//
// Environment:
//   LASTFM_KEY      Last.fm API key (optional; https://www.last.fm/api/account/create)
//   FETCH_CONTACT   contact details for the User-Agent that Wikipedia and MusicBrainz ask
//                   for, e.g. a URL or email address (optional)
//
// Behind an HTTPS proxy, run with NODE_USE_ENV_PROXY=1 (Node >= 22.21).

import { readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { dayNumber, dateKey, isPlayable, answerForms, artistKey } from "../src/core.js";
import { songFromArticle, songsFromPlatinumList, splitArtists, earliest } from "./wiki.mjs";

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? Number(process.argv[i + 1]) : def;
};
const REBUILD = process.argv.includes("--rebuild");
const USE_CURL = process.argv.includes("--curl");
const MIN_UNITS = arg("min-units", 400_000);
const MIN_YEAR = arg("min-year", 1970);
// The only artists whose songs from before MIN_YEAR are in.
const TIMELESS = new Set(["beatles", "rollingstones"]);
const tooOld = (s, year = s.year) => year < MIN_YEAR && ![s.artist, ...(s.artists ?? [])].some((a) => TIMELESS.has(artistKey(a)));
const MIN_VIEWS = arg("min-views", 1000);
const VIEWS_FROM = arg("views-from", 2010);
const VIEW_DAYS = 60;
const VIEWS_RECHECK_DAYS = 28;
const MIN_LISTENERS = arg("min-listeners", 100_000);
const CHART_WEEKS = arg("chart-weeks", 3);
const LIMIT = arg("limit", Infinity);
const LASTFM_KEY = process.env.LASTFM_KEY;
// The puzzle number in UTC, plus 2: no time zone is on that day yet.
const AVAILABLE_FROM = arg("available-from", dayNumber(new Date().toISOString().slice(0, 10)) + 2);
const UA = `MissingVowelsSongFetcher/1.0${process.env.FETCH_CONTACT ? ` (${process.env.FETCH_CONTACT})` : ""}`;

const SONGS_FILE = new URL("../src/songs.js", import.meta.url);
const CACHE_FILE = new URL("../data/cache.json", import.meta.url);

// Not suitable for a general-audience quiz.
const RUDE = /\*|f+u+c+k|\bshit|bitch|nigg|\bcunt|puss(y|ies)\b|motherf|\bwap\b/i;
// Plain Latin text only (skips titles in other scripts, which the clue can't show).
const latin = (s) => /^[\x20-\x7eÀ-ſ‘’“”–—…]+$/.test(s);
const titleKey = (s) => answerForms(s)[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- HTTP ----------

const curl = promisify(execFile);
const nextSlot = new Map();

/** Wait for this host's next free slot, so requests to it are at least gapMs apart even when several are waiting. */
async function pace(host, gapMs) {
  const at = Math.max(Date.now(), nextSlot.get(host) ?? 0);
  nextSlot.set(host, at + gapMs);
  if (at > Date.now()) await sleep(at - Date.now());
}

/** GET a URL, pacing requests per host and retrying when rate limited. */
async function get(url, { gapMs = 250, redirect = "follow" } = {}) {
  const host = new URL(url).host;
  for (let attempt = 0; ; attempt++) {
    await pace(host, gapMs);
    let status, retryAfter, body;
    try {
      if (USE_CURL) {
        const args = ["-sS", "-A", UA, "-w", "\n%{http_code} %header{retry-after}", ...(redirect === "follow" ? ["-L"] : []), url];
        const { stdout } = await curl("curl", args, { maxBuffer: 256 * 1024 * 1024 });
        const nl = stdout.lastIndexOf("\n");
        body = stdout.slice(0, nl);
        [status, retryAfter] = stdout.slice(nl + 1).split(" ").map(Number);
      } else {
        const res = await fetch(url, { headers: { "User-Agent": UA }, redirect });
        status = res.status;
        retryAfter = Number(res.headers.get("retry-after"));
        body = await res.text();
      }
    } catch (e) {
      status = 0; // network error: a reset connection, a timeout…
      if (attempt >= 6) throw e;
    }
    if (status && status !== 429 && status < 500) return { status, body };
    if (attempt >= 8) throw new Error(`GET ${url} failed with ${status}`);
    await sleep(Math.min(120, retryAfter || 2 ** attempt) * 1000);
  }
}

async function getJson(url, opts) {
  const { status, body } = await get(url, opts);
  if (status !== 200) throw new Error(`GET ${url}: ${status} ${body.slice(0, 200)}`);
  return JSON.parse(body);
}

const query = (base, params) => `${base}?${new URLSearchParams(params)}`;
const wikiApi = (params) => getJson(query("https://en.wikipedia.org/w/api.php", { format: "json", formatversion: 2, ...params }), { gapMs: 500 });

// ---------- state ----------

const { SONGS: CURRENT } = await import(SONGS_FILE).catch(() => ({ SONGS: [] }));
const current = REBUILD ? [] : CURRENT.map((s) => ({ ...s }));
const cache = JSON.parse(await readFile(CACHE_FILE, "utf8").catch(() => "{}"));
// Articles are stored parsed, so a change to how they're read (wiki.mjs) means reading them all again.
const PARSER_VERSION = 3;
if (cache.parser !== PARSER_VERSION) { cache.wiki = {}; cache.parser = PARSER_VERSION; }
cache.wiki ??= {};
cache.mb ??= {};
cache.views ??= {};
cache.lastfm ??= {};
cache.chart ??= {};
const saveCache = () => writeFile(CACHE_FILE, JSON.stringify(cache, null, 0).replace(/^\{/, "{\n").replace(/,"(wiki|mb|views|lastfm|chart)":/g, ',\n"$1":') + "\n");

// ---------- 1. Wikipedia song articles with a UK certification ----------

async function searchArticles(award) {
  const found = [];
  const srsearch = `hastemplate:"Certification Table Entry" insource:"region=United Kingdom" insource:"award=${award}" insource:"type=single"`;
  for (let offset = 0; offset < 10_000;) {
    const d = await wikiApi({ action: "query", list: "search", srsearch, srnamespace: 0, srlimit: 500, sroffset: offset, srprop: "timestamp" });
    found.push(...d.query.search.map((r) => ({ id: String(r.pageid), title: r.title, ts: r.timestamp })));
    if (!d.continue) break;
    offset = d.continue.sroffset;
  }
  return found;
}

const pages = new Map();
for (const award of ["Gold", "Platinum"]) for (const p of await searchArticles(award)) pages.set(p.id, p);
console.log(`Wikipedia: ${pages.size} song articles mention a UK Gold or Platinum single.`);

// Read only the articles that changed since the last run.
const changed = [...pages.values()].filter((p) => cache.wiki[p.id]?.ts !== p.ts);
for (let i = 0; i < changed.length; i += 50) {
  const batch = changed.slice(i, i + 50);
  let params = { action: "query", prop: "revisions", rvprop: "content", rvslots: "main", pageids: batch.map((p) => p.id).join("|") };
  for (;;) {
    const d = await wikiApi(params);
    for (const page of d.query.pages) {
      const text = page.revisions?.[0]?.slots?.main?.content;
      if (text == null) continue; // comes in a later "continue" response
      const meta = pages.get(String(page.pageid));
      cache.wiki[page.pageid] = { ts: meta?.ts, song: songFromArticle(page.title, text) };
    }
    if (!d.continue) break;
    params = { ...params, ...d.continue };
  }
  if ((i / 50) % 10 === 9) { process.stdout.write(`  read ${i + batch.length}/${changed.length} articles\n`); await saveCache(); }
}
for (const id of Object.keys(cache.wiki)) if (!pages.has(id)) delete cache.wiki[id];
await saveCache();

// ---------- 2. Wikipedia's Platinum lists ----------

const listSongs = [];
for (const t of ["List of Platinum singles in the United Kingdom awarded since 2000", "List of Platinum singles in the United Kingdom awarded before 2000"]) {
  const { status, body } = await get(query("https://en.wikipedia.org/w/index.php", { title: t, action: "raw" }), { gapMs: 500 });
  if (status !== 200) throw new Error(`Couldn't read "${t}" (${status})`);
  const songs = songsFromPlatinumList(body);
  // A big drop means the page's layout changed: stop rather than quietly shrink the pool.
  if (songs.length < (t.includes("since") ? 800 : 80)) throw new Error(`Only ${songs.length} songs found in "${t}": has the page layout changed?`);
  listSongs.push(...songs);
}
console.log(`Wikipedia: ${listSongs.length} songs in the Platinum lists.`);

// ---------- 3. Merge, clean up and filter ----------

/** "Song (feat. X)" / "Song - Radio Edit" -> "Song". */
const cleanTitle = (t) => t
  .replace(/\s*[\(\[](feat\.?|ft\.?|featuring|with)\s[^\)\]]*[\)\]]/gi, "")
  .replace(/\s+-\s+(live|remaster(ed)?|radio edit|single version|edit|mono|stereo)\b.*$/i, "")
  .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
  .trim();

/** Titles you can also give: without a bracketed part ("(I Can't Get No) Satisfaction" -> "Satisfaction"). */
function altsFor(title) {
  const alts = new Set();
  const bare = title.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  if (bare && bare !== title && isPlayable(bare)) alts.add(bare);
  return [...alts];
}

const merged = new Map();
function addSong(s) {
  const title = cleanTitle(s.title);
  const key = `${titleKey(title)}|${titleKey(s.artists?.[0] ?? s.artist)}`;
  const cur = merged.get(key);
  if (!cur) { merged.set(key, { ...s, title }); return; }
  // Keep the article's spelling of title and artist, the highest certification and the earliest year.
  if (s.units > cur.units) { cur.units = s.units; cur.cert = s.cert; }
  if (!cur.genres?.length && s.genres?.length) cur.genres = s.genres;
  cur.year = earliest(cur.year, s.year);
}
for (const { song } of Object.values(cache.wiki)) if (song) addSong(song);
for (const s of listSongs) addSong(s);

const certified = [...merged.values()]
  // Songs from before MIN_YEAR are out. A song with no year yet gets one from MusicBrainz and is checked again below.
  .filter((s) => s.units >= MIN_UNITS && !tooOld(s) && latin(s.title) && latin(s.artist) && !RUDE.test(s.title) && isPlayable(s.title))
  .sort((a, b) => b.units - a.units);

// One song per title: the best-certified version wins (Alexandra Burke's "Hallelujah", say).
const byTitle = new Map();
for (const s of certified) if (!byTitle.has(titleKey(s.title))) byTitle.set(titleKey(s.title), s);
console.log(`${byTitle.size} certified songs qualify (UK ${MIN_UNITS.toLocaleString("en-GB")}+ units, released ${MIN_YEAR} or later, apart from the Beatles and the Rolling Stones).`);

// ---------- 4. Last.fm (optional) ----------

const lastfm = (params) => getJson(query("https://ws.audioscrobbler.com/2.0/", { api_key: LASTFM_KEY, format: "json", ...params }), { gapMs: 250 });

async function lastfmInfo(s) {
  const key = `${titleKey(s.title)}|${titleKey(s.artist)}`;
  if (!(key in cache.lastfm)) {
    const d = await lastfm({ method: "track.getInfo", artist: s.artists?.[0] ?? s.artist, track: s.title, autocorrect: 1 }).catch(() => ({}));
    cache.lastfm[key] = d.track ? { listeners: Number(d.track.listeners), url: d.track.url } : null;
  }
  return cache.lastfm[key];
}

if (LASTFM_KEY) {
  // This week's UK chart, kept for a couple of months to spot songs that stay in it.
  const d = await lastfm({ method: "geo.getTopTracks", country: "United Kingdom", limit: 200 });
  cache.chart[dateKey()] = (d.tracks?.track ?? []).map((t) => ({ title: t.name, artist: t.artist?.name, url: t.url }));
  const weeks = Object.keys(cache.chart).sort().slice(-9);
  for (const w of Object.keys(cache.chart)) if (!weeks.includes(w)) delete cache.chart[w];
  const count = new Map();
  for (const w of weeks) for (const t of cache.chart[w]) {
    const k = titleKey(cleanTitle(t.title));
    const c = count.get(k) ?? { ...t, title: cleanTitle(t.title), n: 0 };
    c.n++;
    count.set(k, c);
  }
  let fresh = 0;
  for (const [k, t] of count) {
    if (t.n < CHART_WEEKS || byTitle.has(k) || !t.artist || !latin(t.title) || !latin(t.artist) || RUDE.test(t.title) || !isPlayable(t.title)) continue;
    byTitle.set(k, { title: t.title, artist: t.artist, artists: splitArtists(t.artist), units: 0, cert: null, lastfm: t.url, chart: true });
    fresh++;
  }
  console.log(`Last.fm: ${fresh} fresh hit(s) from ${weeks.length} week(s) of the UK chart.`);
} else {
  console.log("Last.fm: skipped (set LASTFM_KEY to filter by listeners and add fresh hits).");
}

// ---------- 5. New songs: Last.fm listeners, MusicBrainz year and cover ----------

const mbEscape = (s) => s.replace(/([+\-&|!(){}\[\]^"~*?:\\\/])/g, "\\$1");
const mbApi = (path, params) => getJson(query(`https://musicbrainz.org/ws/2/${path}`, { fmt: "json", ...params }), { gapMs: 1100 });

async function musicbrainz(s) {
  const key = `${titleKey(s.title)}|${titleKey(s.artist)}`;
  if (key in cache.mb) return cache.mb[key];
  let found = null;
  const artist = s.artists?.[0] ?? s.artist;
  for (const extra of [" AND primarytype:single", ""]) {
    const d = await mbApi("release-group", { query: `releasegroup:"${mbEscape(s.title)}" AND artist:"${mbEscape(artist)}"${extra}`, limit: 5 }).catch(() => ({}));
    const hit = d["release-groups"]?.find((r) => r.score >= 85 && titleKey(r.title) === titleKey(s.title));
    if (hit) { found = { rg: hit.id, year: Number(hit["first-release-date"]?.slice(0, 4)) || undefined }; break; }
  }
  if (found) {
    // 307 = the Cover Art Archive has a front cover (it redirects to the image), 404 = none.
    const { status } = await get(`https://coverartarchive.org/release-group/${found.rg}/front-250`, { gapMs: 200, redirect: "manual" }).catch(() => ({ status: 0 }));
    if (status !== 307 && status !== 302 && status !== 200) found.noCover = true;
  }
  cache.mb[key] = found;
  return found;
}

const known = new Set(current.map((s) => titleKey(s.title)));
let candidates = [...byTitle.values()].filter((s) => !known.has(titleKey(s.title)));

// Gold-only songs need enough readers of their Wikipedia article: a cheap, key-free sign
// that people still know the song. Views are cached and checked again after a month.
// Songs with no year yet are checked too.
const goldOnly = (s) => s.cert && s.units < 600_000 && s.source && !(s.year < VIEWS_FROM);
if (MIN_VIEWS > 0) {
  const today = dateKey();
  const age = (d) => (Date.parse(today) - Date.parse(d)) / 86_400_000;
  const stale = [...new Set(candidates.filter(goldOnly).map((s) => s.source))]
    .filter((t) => !cache.views[t] || age(cache.views[t].at) >= VIEWS_RECHECK_DAYS);
  for (let i = 0; i < stale.length; i += 50) {
    const batch = stale.slice(i, i + 50);
    let params = { action: "query", prop: "pageviews", pvipdays: VIEW_DAYS, titles: batch.join("|"), redirects: 1 };
    const views = new Map();
    for (;;) {
      const d = await wikiApi(params);
      // A title that's now a redirect is reported under the page it points to.
      const from = new Map([...(d.query.normalized ?? []), ...(d.query.redirects ?? [])].map((r) => [r.to, r.from]));
      for (const page of d.query.pages ?? []) {
        if (!page.pageviews) continue;
        const n = Object.values(page.pageviews).reduce((a, v) => a + (v ?? 0), 0);
        let title = page.title;
        while (!batch.includes(title) && from.has(title)) title = from.get(title);
        views.set(title, n);
      }
      if (!d.continue) break;
      params = { ...params, ...d.continue };
    }
    for (const t of batch) cache.views[t] = { at: today, views: views.get(t) ?? 0 };
  }
  if (stale.length) await saveCache();
  const before = candidates.length;
  candidates = candidates.filter((s) => !goldOnly(s) || (cache.views[s.source]?.views ?? 0) >= MIN_VIEWS);
  console.log(`Wikipedia views: ${before - candidates.length} Gold song(s) with under ${MIN_VIEWS.toLocaleString("en-GB")} views in ${VIEW_DAYS} days left out for now.`);
}
candidates = candidates.slice(0, LIMIT);

/** Run fn over items, a few at a time, keeping the results in order. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

// Several songs are looked up at once: each service's own pace (one request a second for
// MusicBrainz) still holds, but one song's cover check doesn't hold up the next lookup.
let looked = 0;
const added = (await mapLimit(candidates, 4, async (s) => {
  if (LASTFM_KEY) {
    const info = await lastfmInfo(s);
    if (!info || info.listeners < MIN_LISTENERS) return null;
    s.lastfm = info.url;
  }
  const mb = await musicbrainz(s);
  if (++looked % 100 === 0) { process.stdout.write(`  looked up ${looked}/${candidates.length} new songs\n`); await saveCache(); }
  const year = earliest(s.year, mb?.year) ?? (s.chart ? new Date().getUTCFullYear() : undefined);
  if (!year || tooOld(s, year)) return null;
  // "Mark Ronson ft Bruno Mars" -> "Mark Ronson featuring Bruno Mars".
  const e = { title: s.title, artist: s.artist.replace(/\s+(?:ft|feat)\.?\s+/gi, " featuring ") };
  if (s.artists?.length && !(s.artists.length === 1 && s.artists[0] === s.artist)) e.artists = s.artists;
  e.year = year;
  const alts = altsFor(s.title);
  if (alts.length) e.alts = alts;
  if (s.genres?.length) e.genres = s.genres;
  if (s.cert) e.cert = s.cert;
  if (mb?.rg && !mb.noCover) e.rg = mb.rg;
  if (s.lastfm) e.lastfm = s.lastfm;
  if (!REBUILD && AVAILABLE_FROM > 1) e.added = AVAILABLE_FROM;
  return e;
})).filter(Boolean);
await saveCache();

// ---------- 6. Refresh certifications on existing songs (never changes a puzzle) ----------

let certChanges = 0;
for (const s of current) {
  const now = byTitle.get(titleKey(s.title));
  if (now?.cert && now.cert !== s.cert && now.units >= 0) { s.cert = now.cert; certChanges++; }
}

if (!added.length && !certChanges && !REBUILD) {
  console.log("No new songs or certification changes.");
  process.exit(0);
}

const all = [...current, ...added];
await writeFile(
  SONGS_FILE,
  `// Generated by scripts/fetch-songs.mjs from Wikipedia (UK certifications), MusicBrainz,\n` +
    `// the Cover Art Archive and Last.fm. Last updated ${dateKey()}.\n` +
    `// Append-only: the daily puzzles are dealt from this list, so never reorder or delete entries.\n` +
    `// To take a song out, give it "retired": <puzzle number> instead.\n` +
    `//   artist:   as credited; shown as the hint and on the results screen\n` +
    `//   artists:  everyone credited, when there's more than one (two songs by the same\n` +
    `//             artist never share a day)\n` +
    `//   alts:     other answers that count\n` +
    `//   genres:   the game's genres it's in (pop, rock, hiphop, dance), from Wikipedia.\n` +
    `//             Like "year" (which sets its decade), never changed once set, so genre and\n` +
    `//             decade puzzles never change\n` +
    `//   cert:     UK certification (refreshed weekly; doesn't affect puzzles)\n` +
    `//   rg:       MusicBrainz release group, for the cover from the Cover Art Archive\n` +
    `//   lastfm:   the song's Last.fm page\n` +
    `//   added:    first puzzle number the song can appear in (missing = from puzzle #1)\n` +
    `export const SONGS = [\n${all.map((s) => "  " + JSON.stringify(s) + ",").join("\n")}\n];\n`,
);
console.log(`${added.length} new song(s) added${REBUILD || AVAILABLE_FROM <= 1 ? "" : `, available from puzzle #${AVAILABLE_FROM}`}; ${certChanges} certification update(s); ${all.length} in total.`);
for (const s of added.slice(0, 30)) console.log(`  + ${s.title} by ${s.artist} (${s.year}${s.cert ? `, ${s.cert}` : ""})`);
if (added.length > 30) console.log(`  … and ${added.length - 30} more`);
