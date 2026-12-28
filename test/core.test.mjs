import { test } from "node:test";
import assert from "node:assert/strict";
import { SONGS } from "../src/songs.js";
import {
  removeVowels, isCorrect, isPlayable, preparePool, songsForDay, puzzle, formatTime, dayNumber, dateKey,
  artistKey, songUrl, coverUrl, listenLinks, shareSquare, LAUNCH, CATEGORIES, categoryPool, inCategory, isPreview, PREVIEW_HOLDBACK,
  puzzleDateKey, msUntilNextPuzzle,
} from "../src/core.js";

const song = (title, alts = []) => ({ title, alts });

test("removeVowels gives one continuous consonant string", () => {
  assert.equal(removeVowels("Bohemian Rhapsody"), "BHMNRHPSDY");
  assert.equal(removeVowels("Don't Stop Me Now"), "DNTSTPMNW");
  assert.equal(removeVowels("99 Red Balloons"), "99RDBLLNS");
  assert.equal(removeVowels("Déjà Vu"), "DJV");
});

test("answers: spaces count, punctuation, case and accents don't", () => {
  assert.ok(isCorrect("bohemian rhapsody", song("Bohemian Rhapsody")));
  assert.ok(!isCorrect("bohemianrhapsody", song("Bohemian Rhapsody")));
  assert.ok(isCorrect("dont stop me now", song("Don't Stop Me Now")));
  assert.ok(isCorrect("mr brightside", song("Mr. Brightside")));
  assert.ok(isCorrect("ob la di ob la da", song("Ob-La-Di, Ob-La-Da")));
  // What phone keyboards insert with autocorrect on
  assert.ok(isCorrect("Don\u2019t Stop Me Now", song("Don't Stop Me Now")));
  assert.ok(isCorrect("Bohemian Rhapsody. ", song("Bohemian Rhapsody")));
  assert.ok(isCorrect("Bohemian\u00a0Rhapsody", song("Bohemian Rhapsody")));
  assert.ok(isCorrect("Ob\u2013La\u2013Di, Ob\u2014La\u2014Da", song("Ob-La-Di, Ob-La-Da")));
  assert.ok(isCorrect("ob la di ob la da", song("Ob\u2013La\u2013Di, Ob-La-Da")));
  assert.ok(isCorrect("obladi oblada", song("Ob-La-Di, Ob-La-Da")));
  assert.ok(isCorrect("satisfaction", song("(I Can't Get No) Satisfaction", ["Satisfaction"])));
  assert.ok(isCorrect("deja vu", song("Déjà Vu")));
  assert.ok(isCorrect("rock and roll", song("Rock & Roll")));
  assert.ok(!isCorrect("", song("Bohemian Rhapsody")));
});

test("short titles: at least 3 consonants, and never digits alone", () => {
  assert.ok(!isPlayable("Halo")); // HL
  assert.ok(isPlayable("Hello")); // HLL
  assert.ok(isPlayable("Toxic")); // TXC
  assert.ok(isPlayable("Angels")); // NGLS
  assert.ok(isPlayable("Hey Ya")); // HYY, two words
  assert.ok(isPlayable("Wonderwall"));
  assert.ok(!isPlayable("1999"));
  assert.ok(isPlayable("7 Rings"));
});

test("artist keys match 'The' and accents", () => {
  assert.equal(artistKey("The Killers"), artistKey("Killers"));
  assert.equal(artistKey("Beyoncé"), artistKey("Beyonce"));
  assert.notEqual(artistKey("Oasis"), artistKey("Blur"));
});

test("pool is deduplicated by title and drops unguessable titles", () => {
  const pool = preparePool(SONGS);
  const keys = pool.map((s) => s.title.toLowerCase());
  assert.equal(new Set(keys).size, keys.length);
  for (const s of pool) assert.ok(isPlayable(s.title), s.title);
  assert.ok(pool.length >= 300, `only ${pool.length} songs`);
});

test("each day has 10 distinct songs, the same for everyone, with no repeats until the list runs out", () => {
  const pool = preparePool(SONGS);
  const a = songsForDay(pool, LAUNCH);
  assert.equal(a.length, 10);
  assert.deepEqual(a.map((s) => s.title), songsForDay(preparePool(SONGS), LAUNCH).map((s) => s.title));
  const seen = new Set();
  const days = Math.min(200, Math.floor(pool.length / 10) - 5);
  for (let n = 1; n <= days; n++) {
    const day = puzzle(pool, n);
    assert.equal(new Set(day).size, 10);
    for (const s of day) {
      assert.ok(!seen.has(s.title), `${s.title} repeated on puzzle ${n}`);
      seen.add(s.title);
    }
  }
});

test("adding songs later never changes earlier puzzles", () => {
  const before = preparePool(SONGS);
  const extra = [
    { title: "Totally New Banger", artist: "Somebody New", year: 2030, added: 40 },
    { title: "Another Fresh Single", artist: "Someone Else", year: 2030, added: 40 },
  ];
  const after = preparePool([...SONGS, ...extra]);
  for (let n = 1; n < 40; n++) {
    assert.deepEqual(puzzle(after, n).map((s) => s.title), puzzle(before, n).map((s) => s.title), `puzzle ${n} changed`);
  }
});

test("retired songs stop appearing", () => {
  const pool = preparePool(SONGS.map((s, i) => (i < 300 ? { ...s, retired: 5 } : s)));
  for (let n = 5; n < 20; n++) for (const s of puzzle(pool, n)) assert.ok(s.retired > n);
});

test("no day has two songs by the same artist, featured artists included", () => {
  const pool = preparePool(SONGS);
  const [y, m, d] = LAUNCH.split("-").map(Number);
  for (let i = 0; i < 300; i++) {
    const key = dateKey(new Date(y, m - 1, d + i));
    const used = new Set();
    for (const s of songsForDay(pool, key)) {
      for (const k of s.series) {
        assert.ok(!used.has(k), `${key}: two songs by ${k}`);
        used.add(k);
      }
    }
  }
  const feat = preparePool([{ title: "Song One Here", artist: "Ed Sheeran featuring Khalid", artists: ["Ed Sheeran", "Khalid"], year: 2000 }])[0];
  assert.deepEqual(feat.series, ["a:edsheeranfeaturingkhalid", "a:edsheeran", "a:khalid"]);
});

test("helpers", () => {
  assert.equal(formatTime(83_400), "01:23.4");
  assert.equal(formatTime(0), "00:00.0");
  assert.equal(dayNumber(LAUNCH), 1);
  const [y, m, d] = LAUNCH.split("-").map(Number);
  assert.equal(dayNumber(dateKey(new Date(y, m - 1, d + 1))), 2);
  assert.equal(shareSquare({ status: "correct" }), "🟩");
  assert.equal(shareSquare({ status: "correct", hint: true }), "🟨");
  assert.equal(shareSquare({ status: "skipped", hint: true }), "⬜");
});

test("links: Last.fm for the title, searches for listening, covers from the Cover Art Archive", () => {
  const s = { title: "Don't Look Back in Anger", artist: "Oasis" };
  assert.equal(songUrl(s), "https://www.last.fm/music/Oasis/_/Don't+Look+Back+in+Anger");
  assert.equal(songUrl({ ...s, lastfm: "https://www.last.fm/music/Oasis/_/x" }), "https://www.last.fm/music/Oasis/_/x");
  assert.deepEqual(listenLinks(s).map((l) => l.name), ["Spotify", "Apple Music", "YouTube Music"]);
  assert.equal(coverUrl({ rg: "abc" }), "https://coverartarchive.org/release-group/abc/front-250");
  assert.equal(coverUrl({}), null);
});

test("every song has an artist and a year", () => {
  for (const s of preparePool(SONGS)) {
    assert.ok(s.artist, s.title);
    assert.ok(Number.isInteger(s.year) && s.year > 1900 && s.year < 2100, `${s.title}: ${s.year}`);
    // Songs are from 1970 on; the Beatles and the Rolling Stones are the only exceptions.
    const timeless = s.series.some((k) => k === "a:beatles" || k === "a:rollingstones");
    assert.ok(s.year >= 1970 || timeless, `${s.title} by ${s.artist} is from ${s.year}`);
  }
});

test("the release version matches the site's files (run `npm run stamp` if this fails)", async () => {
  const { computeVersion, currentVersion } = await import("../scripts/stamp.mjs");
  const expected = await computeVersion();
  const cur = await currentVersion();
  assert.equal(cur.html, expected, "index.html is out of date: run `npm run stamp`");
  assert.equal(cur.js, expected, "src/version.js is out of date: run `npm run stamp`");
  assert.equal(cur.css, expected, "style.css is out of date: run `npm run stamp`");
});

test("every game has enough songs, and its own songs each day", () => {
  const pool = preparePool(SONGS);
  for (const c of CATEGORIES) {
    const songs = categoryPool(pool, c.id);
    assert.ok(songs.length >= 100, `${c.label}: only ${songs.length} songs`);
    const day = songsForDay(pool, LAUNCH, c.id);
    assert.equal(day.length, 10, c.label);
    for (const s of day) assert.ok(inCategory(s, c.id), `${s.title} isn't ${c.label}`);
  }
  // Different games deal differently, even where they share songs.
  const all = songsForDay(pool, LAUNCH, "all").map((s) => s.title);
  const pop = songsForDay(pool, LAUNCH, "pop").map((s) => s.title);
  assert.notDeepEqual(all, pop);
});

test("decades come from the year, genres from the song", () => {
  const s = { year: 1985, genres: ["pop", "rock"] };
  assert.ok(inCategory(s, "80s") && !inCategory(s, "90s"));
  assert.ok(inCategory(s, "pop") && inCategory(s, "rock") && !inCategory(s, "dance"));
  assert.ok(inCategory(s, "all"));
  assert.ok(!inCategory({ year: 1967, genres: [] }, "70s"));
});

test("each game keeps one artist per day and never changes when songs are added later", () => {
  const before = preparePool(SONGS);
  const extra = [{ title: "Brand New Rock Song", artist: "New Band", year: 2030, genres: ["rock"], added: 30 }];
  const after = preparePool([...SONGS, ...extra]);
  for (const c of CATEGORIES) {
    for (let n = 1; n < 30; n++) {
      const day = puzzle(after, n, c.id);
      assert.deepEqual(day.map((s) => s.title), puzzle(before, n, c.id).map((s) => s.title), `${c.label} puzzle ${n} changed`);
      const used = new Set();
      for (const s of day) for (const k of s.series) { assert.ok(!used.has(k), `${c.label} #${n}: two songs by ${k}`); used.add(k); }
    }
  }
});

test("before launch each game plays a preview that keeps launch day and the weeks after it unseen", () => {
  const pool = preparePool(SONGS);
  const [y, m, d] = LAUNCH.split("-").map(Number);
  const before = (n) => dateKey(new Date(y, m - 1, d - n));
  assert.equal(isPreview(before(1)), true);
  assert.equal(isPreview(LAUNCH), false);
  for (const c of CATEGORIES) {
    const held = new Set();
    for (let n = 1; n <= PREVIEW_HOLDBACK; n++) for (const s of puzzle(pool, n, c.id)) held.add(s.title);
    const sets = [];
    for (let n = 1; n <= 7; n++) {
      const day = songsForDay(pool, before(n), c.id);
      assert.equal(day.length, 10, `${c.label} preview ${n} days before`);
      assert.equal(new Set(day.map((s) => s.title)).size, 10);
      const artists = day.flatMap((s) => s.series);
      assert.equal(new Set(artists).size, artists.length, `${c.label}: an artist twice in a preview`);
      for (const s of day) {
        assert.ok(!held.has(s.title), `${c.label}: ${s.title} is in an early puzzle`);
        assert.ok(inCategory(s, c.id));
      }
      // Same for everyone, and a different set each day.
      assert.deepEqual(day.map((s) => s.title), songsForDay(preparePool(SONGS), before(n), c.id).map((s) => s.title));
      sets.push(day.map((s) => s.title).join("|"));
    }
    assert.equal(new Set(sets).size, sets.length);
  }
  // Launch day is still puzzle #1.
  assert.deepEqual(songsForDay(pool, LAUNCH).map((s) => s.title), puzzle(pool, 1).map((s) => s.title));
});

test("the puzzle switches at 9pm local time", () => {
  assert.equal(puzzleDateKey(new Date(2026, 11, 1, 20, 59, 59)), "2026-12-01");
  assert.equal(puzzleDateKey(new Date(2026, 11, 1, 21, 0, 0)), "2026-12-02");
  assert.equal(puzzleDateKey(new Date(2026, 11, 31, 22, 0)), "2027-01-01");
  assert.equal(puzzleDateKey(new Date(2026, 11, 2, 0, 30)), "2026-12-02");
  assert.equal(msUntilNextPuzzle(new Date(2026, 11, 1, 20, 0)), 3600_000);
  assert.equal(msUntilNextPuzzle(new Date(2026, 11, 1, 21, 0)), 24 * 3600_000);
});

test("the preview hands over to puzzle #1 at 9pm the evening before launch", () => {
  const [y, m, d] = LAUNCH.split("-").map(Number);
  assert.equal(isPreview(puzzleDateKey(new Date(y, m - 1, d - 1, 20, 59, 59))), true);
  assert.equal(dayNumber(puzzleDateKey(new Date(y, m - 1, d - 1, 21, 0, 0))), 1);
});

test("answers: British and American spellings both count", () => {
  for (const [typed, title] of [
    ["true colours", "True Colors"], ["colours of the wind", "Colors of the Wind"], ["rumor has it", "Rumour Has It"],
    ["drivers licence", "Drivers License"], ["my favorite game", "My Favourite Game"], ["apologise", "Apologize"],
    ["bejewelled", "Bejeweled"], ["stacys mum", "Stacy's Mom"], ["savior", "Saviour"], ["crystallised", "Crystalised"],
  ]) assert.ok(isCorrect(typed, song(title)), `${typed} for ${title}`);
  assert.ok(!isCorrect("true colors", song("True Blue")));
  assert.ok(!isCorrect("our", song("Or"))); // only in the words that really differ
  const mummy = SONGS.find((s) => s.title === "I Saw Mommy Kissing Santa Claus");
  assert.ok(isCorrect("i saw mummy kissing santa claus", mummy));
});
