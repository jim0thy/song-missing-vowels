// The repo hosts facts only (titles, artists, years, certifications, IDs). Covers and
// anything else that belongs to someone else stay on the services' own servers: the page
// loads covers straight from the Cover Art Archive with an <img> tag.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { SONGS } from "../src/songs.js";

const root = new URL("../", import.meta.url);

async function files(dir = root, prefix = "") {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name === ".git" || e.name === "node_modules") continue;
    if (e.isDirectory()) out.push(...(await files(new URL(`${e.name}/`, dir), `${prefix}${e.name}/`)));
    else out.push(`${prefix}${e.name}`);
  }
  return out;
}

test("the repo holds no images, audio or video", async () => {
  const media = (await files()).filter((f) => /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|mp3|m4a|aac|ogg|oga|wav|flac|mp4|m4v|webm|mov)$/i.test(f));
  assert.deepEqual(media, []);
});

test("songs.js holds only facts and IDs, and links only to Last.fm", () => {
  const allowed = new Set(["title", "artist", "artists", "year", "alts", "genres", "cert", "rg", "lastfm", "added", "retired"]);
  for (const s of SONGS) {
    for (const k of Object.keys(s)) assert.ok(allowed.has(k), `${s.title}: unexpected field "${k}"`);
    if (s.rg) assert.match(s.rg, /^[0-9a-f-]{36}$/, `${s.title}: rg should be a MusicBrainz ID`);
    if (s.lastfm) assert.match(s.lastfm, /^https:\/\/www\.last\.fm\//, s.title);
  }
});

test("the lookup cache holds only facts, with no page text or images", async () => {
  const text = await readFile(new URL("data/cache.json", root), "utf8").catch(() => "{}");
  assert.ok(!/data:image|\.(png|jpe?g|gif|webp)\b/i.test(text), "cache.json mentions an image");
  const cache = JSON.parse(text);
  const songKeys = new Set(["title", "artist", "artists", "units", "cert", "year", "genres", "source"]);
  for (const { song } of Object.values(cache.wiki ?? {})) {
    for (const k of Object.keys(song ?? {})) assert.ok(songKeys.has(k), `cache.wiki: unexpected field "${k}"`);
  }
  for (const v of Object.values(cache.mb ?? {})) {
    for (const k of Object.keys(v ?? {})) assert.ok(["rg", "year", "noCover"].includes(k), `cache.mb: unexpected field "${k}"`);
  }
  for (const v of Object.values(cache.views ?? {})) {
    assert.deepEqual(Object.keys(v).sort(), ["at", "views"], "cache.views should hold only a date and a count");
  }
});
