// Pure game logic, shared by the browser app, the song fetch script and the tests.

export const SONGS_PER_DAY = 10;
const VOWELS = /[aeiou]/gi;

/** Strip accents: "Beyoncé" -> "Beyonce". */
export function stripAccents(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** "Bohemian Rhapsody" -> "BHMNRHPSDY": consonants (and digits) only, no spaces or punctuation. */
export function removeVowels(title) {
  return stripAccents(title).replace(/[^a-z0-9]/gi, "").replace(VOWELS, "").toUpperCase();
}

/**
 * Canonical form for comparing answers. Spaces matter; punctuation doesn't.
 * "&"/"+" read as "and". Hyphens and slashes may be typed as nothing or as a space,
 * so "Ob-La-Di" matches "obladi" and "ob la di"; we return every allowed form.
 */
export function answerForms(s) {
  // Phone keyboards insert "smart" characters: curly quotes (dropped below with the other
  // punctuation), en/em dashes for "--", ellipses and non-breaking spaces. Dashes act as hyphens.
  const base = stripAccents(s).toLowerCase().replace(/\s/g, " ").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s*[&+]\s*/g, " and ");
  const tidy = (t) => t.replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
  return [...new Set([tidy(base.replace(/[-\/]/g, "")), tidy(base.replace(/[-\/]/g, " "))])];
}

/**
 * British and American spellings read as the same word, so "colour" matches "color" and
 * "licence" matches "license", whichever the title uses. Only for comparing, never shown.
 * An unfinished "colou" works too, for suggestions as you type. (Same in every game.)
 */
const SPELLINGS = [
  [/(colo|favo|neighbo|hono|humo|rumo|labo|harbo|armo|savio|behavio|flavo|glamo|vapo|parlo|endeavo|odo|vigo|valo|splendo|savo|clamo|tumo)u(?=r|$)/g, "$1"],
  [/\b(theat|cent|fib|lit|(?:kilo|centi|milli)?met|somb|spect|calib|sab|lust)re(s?)\b/g, "$1er$2"],
  [/crystall?i[sz](?=e|i|a)/g, "crystaliz"],
  [/(apolog|real|organ|recogn|critic|equal|galvan|hypnot|mesmer|woman|civil|terror|vandal|normal|special|memor|fantas|idol|immortal|agon|sympath|harmon|modern|polar|pulver|demon|author|final|summar|emphas|monopol|victim|scandal|visual|global|legal|optim|minim|maxim|util|social|energ|colon|traumat|tantal|neutral|mobil|patron|revolution)is(?=e|i|a)/g, "$1iz"],
  [/(anal|paral|catal)ys(?=e|i)/g, "$1yz"],
  [/jewellery/g, "jewelry"],
  [/(travel|cancel|marvel|level|label|model|signal|rival|duel|fuel|jewel|tunnel|counsel|quarrel|total|shovel|channel|panel)l(?=ed|ing|er|or|ous)/g, "$1"],
  [/\b(lic|def|off|pret)ence/g, "$1ense"],
  [/\bpractis/g, "practic"], [/fulfill?/g, "fulfil"], [/skillful/g, "skilful"], [/judgement/g, "judgment"],
  [/\bgrey/g, "gray"], [/\bmum(s?)\b/g, "mom$1"], [/pyjama/g, "pajama"], [/\btyre/g, "tire"],
  [/\bcos(?=y|ie)/g, "coz"], [/\bcheque/g, "check"], [/\bkerb/g, "curb"], [/plough/g, "plow"],
  [/aluminium/g, "aluminum"], [/aeroplane/g, "airplane"], [/moustache/g, "mustache"],
  [/doughnut/g, "donut"], [/sulph/g, "sulf"], [/\bsceptic/g, "skeptic"], [/manoeuvre/g, "maneuver"],
  [/catalogue/g, "catalog"], [/\bprogramme(s?)\b/g, "program$1"], [/\baxe\b/g, "ax"], [/\bwhisky/g, "whiskey"],
];
export const oneSpelling = (s) => SPELLINGS.reduce((t, [from, to]) => t.replace(from, to), s.toLowerCase());

export function isCorrect(guess, song) {
  const guesses = answerForms(guess).filter(Boolean).map(oneSpelling);
  if (!guesses.length) return false;
  return [song.title, ...(song.alts ?? [])].some((t) => answerForms(t).some((a) => guesses.includes(oneSpelling(a))));
}

/**
 * Is a title a fair clue? It needs at least 3 consonants: "Hello" -> "HLL" and
 * "Toxic" -> "TXC" are in, "Halo" -> "HL" is too short to guess. A clue that is only
 * digits gives the answer away ("1999").
 */
export function isPlayable(title) {
  const masked = removeVowels(title);
  if (/^\d*$/.test(masked)) return false;
  return masked.length >= 3;
}

/** A key for "the same artist": "The Beatles" and "Beatles" match, "Beyoncé" and "Beyonce" too. */
export function artistKey(name) {
  return stripAccents(String(name)).toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]/g, "");
}

/** Turn the raw song list into unique, playable song objects. */
export function preparePool(raw) {
  const seen = new Set();
  const pool = [];
  for (const s of raw) {
    const { title, artist, artists = [artist], year, alts = [], genres = [], cert, rg, lastfm, added = 1, retired = Infinity } = s;
    const key = answerForms(title)[0];
    if (seen.has(key) || !isPlayable(title)) continue;
    seen.add(key);
    // Two songs by the same artist (including featured artists) never share a day.
    const series = [...new Set([artist, ...artists].map(artistKey).filter(Boolean))].map((k) => `a:${k}`);
    pool.push({ title, artist, artists, year, alts, genres, cert, rg, lastfm, masked: removeVowels(title), series, added, retired });
  }
  return pool;
}

/**
 * The games you can choose from. Each is its own daily puzzle, dealt from the songs in it.
 * A song's genres and year never change once it's in the list, so neither do these puzzles.
 */
export const CATEGORIES = [
  { id: "all", label: "All genres", group: "all" },
  { id: "pop", label: "Pop", group: "genre" },
  { id: "rock", label: "Rock & Indie", group: "genre" },
  { id: "hiphop", label: "Hip-hop & R&B", group: "genre" },
  { id: "dance", label: "Dance & Electronic", group: "genre" },
  ...[1970, 1980, 1990, 2000, 2010, 2020].map((from) => ({ id: `${String(from).slice(2)}s`, label: `${String(from).slice(2)}s`, group: "decade", from })),
];
export const category = (id) => CATEGORIES.find((c) => c.id === id);

export function inCategory(song, id) {
  const c = category(id);
  if (!c) return false;
  if (c.group === "all") return true;
  if (c.group === "genre") return song.genres.includes(c.id);
  return song.year >= c.from && song.year < c.from + 10;
}

const categoryPools = new WeakMap();
/** The songs in a game, as a stable array (each game keeps its own schedule). */
export function categoryPool(pool, id) {
  let m = categoryPools.get(pool);
  if (!m) categoryPools.set(pool, (m = new Map()));
  if (!m.has(id)) m.set(id, id === "all" ? pool : pool.filter((s) => inCategory(s, id)));
  return m.get(id);
}

/** A number from a game's id, so each game's deal is shuffled differently. */
const saltOf = (id) => [...id].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0, id === "all" ? 0 : 0x811c9dc5);

// Small seeded PRNG (mulberry32) so every player gets the same songs on the same day.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(arr, seed) {
  const rand = mulberry32(seed);
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Local calendar date as "YYYY-MM-DD". */
export function dateKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Each day's puzzle starts at 9pm the evening before, in the player's local time. */
export const RESET_HOUR = 21;

/** The date of the puzzle being played at a given moment: from 9pm onwards, it's tomorrow's. */
export function puzzleDateKey(now = new Date()) {
  if (now.getHours() < RESET_HOUR) return dateKey(now);
  return dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
}

/**
 * Puzzle #1 is launch day. Set this to the launch date before going live (and run
 * `npm run fetch-songs -- --rebuild` if it moves, so no song is "added" before #1).
 */
export const LAUNCH = "2026-12-07";
const EPOCH = Date.UTC(...LAUNCH.split("-").map((n, i) => Number(n) - (i === 1 ? 1 : 0)));
const DAY_MS = 86400000;

/** Puzzle number for a "YYYY-MM-DD" date: 1 on launch day, increasing by one each day. */
export function dayNumber(key) {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH) / DAY_MS) + 1;
}

const yearOfPuzzle = (n) => new Date(EPOCH + (n - 1) * DAY_MS).getUTCFullYear();

/** New releases (this year or last) that haven't appeared yet get up to this many slots a day. */
export const DEBUTS_PER_DAY = 2;

/**
 * Deal puzzle n. Every puzzle is worked out in turn from puzzle #1, so the result only
 * depends on the songs available up to that day. Songs added later (with a future
 * "added" number) can't change puzzles that have already happened.
 *
 * - Up to DEBUTS_PER_DAY slots go to new releases that haven't been used yet, to keep it fresh.
 * - The rest go to the songs that have gone longest without appearing (never-used first),
 *   so every song comes round before any repeats.
 * - No two songs by the same artist share a day.
 */
function dealDay(pool, n, lastUsed, salt) {
  const rand = mulberry32((0x5eed ^ Math.imul(n, 0x9e3779b1) ^ salt) >>> 0);
  const avail = [];
  for (const s of pool) if (s.added <= n && n < s.retired) avail.push({ s, r: rand(), u: lastUsed.get(s) ?? 0 });
  const picked = [];
  const series = new Set();
  const take = (s) => {
    if (picked.includes(s) || s.series.some((k) => series.has(k))) return;
    picked.push(s);
    s.series.forEach((k) => series.add(k));
  };

  const year = yearOfPuzzle(n);
  const debuts = avail.filter((x) => x.u === 0 && x.s.year >= year - 1).sort((a, b) => a.r - b.r);
  for (const x of debuts) { if (picked.length >= DEBUTS_PER_DAY) break; take(x.s); }

  // Only the songs that have gone longest without appearing can be picked, so sort just those.
  const us = [...new Set(avail.map((x) => x.u))].sort((a, b) => a - b);
  for (const u of us) {
    if (picked.length >= SONGS_PER_DAY) break;
    const group = avail.filter((x) => x.u === u).sort((a, b) => a.r - b.r);
    for (const x of group) { if (picked.length >= SONGS_PER_DAY) break; take(x.s); }
  }

  for (const s of picked) lastUsed.set(s, n);
  return shuffled(picked, Math.floor(rand() * 2 ** 32));
}

const schedules = new WeakMap();

/** The songs for puzzle number n (n >= 1) of a game ("all", "rock", "80s"…). */
export function puzzle(pool, n, id = "all") {
  const songs = categoryPool(pool, id);
  let s = schedules.get(songs);
  if (!s) schedules.set(songs, (s = { days: [null], lastUsed: new Map() }));
  while (s.days.length <= n) s.days.push(dealDay(songs, s.days.length, s.lastUsed, saltOf(id)));
  return s.days[n];
}

/** Songs in a game's first this-many puzzles are kept out of the pre-launch previews. */
export const PREVIEW_HOLDBACK = 14;

/**
 * A preview puzzle for a day before launch. It's dealt from the songs that won't come up
 * in the game's first PREVIEW_HOLDBACK puzzles, so playing early doesn't spoil launch day
 * or the weeks after it. Each day before launch gets its own set.
 */
export function previewPuzzle(pool, key, id = "all") {
  const songs = categoryPool(pool, id);
  const held = new Set();
  for (let n = 1; n <= PREVIEW_HOLDBACK; n++) for (const s of puzzle(pool, n, id)) held.add(s);
  const seed = (0x9e1e ^ Math.imul(dayNumber(key) - 1, 0x85ebca6b) ^ saltOf(id)) >>> 0;
  const picked = [];
  const series = new Set();
  for (const s of shuffled(songs.filter((s) => !held.has(s) && s.added <= 1 && s.retired > 1), seed)) {
    if (picked.length >= SONGS_PER_DAY) break;
    if (s.series.some((k) => series.has(k))) continue;
    picked.push(s);
    s.series.forEach((k) => series.add(k));
  }
  return picked;
}

/** Is a "YYYY-MM-DD" date before launch (when the game shows a preview puzzle)? */
export const isPreview = (key) => dayNumber(key) < 1;

/** A game's 10 songs for a "YYYY-MM-DD" date: a preview before launch, then puzzle #1, #2… */
export function songsForDay(pool, key, id = "all") {
  return isPreview(key) ? previewPuzzle(pool, key, id) : puzzle(pool, dayNumber(key), id);
}

/** Last.fm writes spaces as "+" and escapes the rest. */
const lastfmPart = (s) => encodeURIComponent(s).replace(/%20/g, "+");

/** Where a song's title links to on the results screen: its Last.fm page. */
export function songUrl(song) {
  return song.lastfm ?? `https://www.last.fm/music/${lastfmPart(song.artist)}/_/${lastfmPart(song.title)}`;
}

/** Search for the song on other services (no API involved: these are ordinary search pages). */
export function listenLinks(song) {
  const q = encodeURIComponent(`${song.artist} ${song.title}`);
  return [
    { name: "Spotify", url: `https://open.spotify.com/search/${q}` },
    { name: "Apple Music", url: `https://music.apple.com/gb/search?term=${q}` },
    { name: "YouTube Music", url: `https://music.youtube.com/search?q=${q}` },
  ];
}

/** The cover of the song's single, from the Cover Art Archive (250 or 500 px), or null. */
export function coverUrl(song, size = 250) {
  return song.rg ? `https://coverartarchive.org/release-group/${song.rg}/front-${size}` : null;
}

/** 83_400 ms -> "01:23.4" */
export function formatTime(ms) {
  const tenths = Math.floor(ms / 100);
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${tenths % 10}`;
}

/** Milliseconds until the next puzzle starts (the next local 9pm). */
export function msUntilNextPuzzle(now = new Date()) {
  let next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), RESET_HOUR);
  if (next <= now) next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, RESET_HOUR);
  return next - now;
}

/** The share grid square for a result: 🟩 got it, 🟨 got it with the artist hint, ⬜ skipped. */
export function shareSquare(result) {
  if (result.status !== "correct") return "⬜";
  return result.hint ? "🟨" : "🟩";
}
