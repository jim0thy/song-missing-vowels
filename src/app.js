// A cached page from before versioning loads this file directly: reload once for a fresh page.
if (!document.documentElement.dataset.v) {
  let done = false;
  try { done = sessionStorage.getItem("mssng-vwls-songs:reloaded-for") === "unversioned"; sessionStorage.setItem("mssng-vwls-songs:reloaded-for", "unversioned"); } catch {}
  if (!done) { location.replace(`${location.pathname}?fresh=${Date.now()}`); await new Promise(() => {}); }
}

// Loaded by main.js. Imports carry the same ?v= version so the browser never mixes
// these files with older cached copies.
const v = new URL(import.meta.url).search;
const { SONGS } = await import(`./songs.js${v}`);
const {
  SONGS_PER_DAY, CATEGORIES, category, preparePool, songsForDay, puzzleDateKey, dayNumber, isPreview,
  isCorrect, formatTime, msUntilNextPuzzle, songUrl, coverUrl, listenLinks, shareSquare,
} = await import(`./core.js${v}`);

const $ = (id) => document.getElementById(id);
const STORAGE_PREFIX = "mssng-vwls-songs:";

const today = puzzleDateKey();
// Before launch the game plays a preview set, labelled "Preview" instead of a number.
const puzzleName = isPreview(today) ? "Preview" : `#${dayNumber(today)}`;
const pool = preparePool(SONGS);

// ---- persistence (progress survives a refresh, and the timer keeps running) ----
// Each game ("all", "rock", "80s"…) has its own saved progress for the day. Saved progress
// records which songs it was for: if the game's songs have changed since (the song list
// was updated), the old progress no longer matches and is dropped.
const storageKey = (id) => `${STORAGE_PREFIX}${today}:${id}`;
const idsOf = (songs) => songs.map((s) => s.title).join("|");
function loadFor(id, songs) {
  try {
    const s = JSON.parse(localStorage.getItem(storageKey(id)));
    if (s && Array.isArray(s.results) && s.songs === idsOf(songs)) return s;
  } catch {}
  return null;
}
function save() {
  try {
    localStorage.setItem(storageKey(game.id), JSON.stringify(state));
    // Tidy up old days.
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(STORAGE_PREFIX) && !k.startsWith(`${STORAGE_PREFIX}${today}:`)) localStorage.removeItem(k);
    }
  } catch {}
}

// The game being played: its category, its 10 songs and the progress through them.
let game = null, songs = [], state = null;
function selectGame(id) {
  game = category(id) ?? category("all");
  songs = songsForDay(pool, today, game.id);
  state = loadFor(game.id, songs) ?? { songs: idsOf(songs), results: [], songStart: null, wrong: 0, hint: false };
  history.replaceState(null, "", `${location.pathname}?g=${game.id}`);
  $("game-label").textContent = game.label;
}

// ---- screens ----
function show(name) {
  for (const s of ["intro", "play", "results"]) $(`screen-${s}`).hidden = s !== name;
  $("games-link").hidden = name === "intro";
  document.body.dataset.screen = name;
  scrollTo(0, 0);
}

$("puzzle-label").textContent = puzzleName;

/**
 * Show a clue on the display as large as it will comfortably fit. Long clues are split
 * into 2–3 even lines rather than wrapping at an arbitrary letter, and short ones are
 * capped so they don't balloon.
 */
const CHAR_EM = 0.6 + 0.12; // Courier advance width + letter-spacing
const LINE = 1.15;
function fitClue(el, text) {
  el.dataset.text = text;
  el.setAttribute("aria-label", text);
  const screen = el.parentElement;
  const cs = getComputedStyle(screen);
  const w = screen.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const h = screen.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const max = Math.min(44, w / 6);
  let best = { k: 1, size: 0 };
  for (let k = 1; k <= 4; k++) {
    const perLine = Math.ceil(text.length / k);
    const size = Math.min(max, w / (perLine * CHAR_EM), h / (k * LINE));
    if (size > best.size + 0.5) best = { k, size };
  }
  const lines = Math.min(best.k, text.length);
  const base = Math.floor(text.length / lines), extra = text.length % lines;
  const parts = [];
  for (let i = 0, pos = 0; i < lines; i++) {
    const len = base + (i < extra ? 1 : 0);
    parts.push(text.slice(pos, pos + len));
    pos += len;
  }
  el.style.fontSize = `${Math.max(18, Math.floor(best.size))}px`;
  el.replaceChildren(...parts.map((t) => Object.assign(document.createElement("span"), { className: "line", textContent: t })));
}
addEventListener("resize", () => {
  const clue = $("masked-title");
  if (clue.dataset.text && clue.offsetParent) fitClue(clue, clue.dataset.text);
});

// ---- choosing a game ----
// A game needs a full set of songs (a new list might not have enough in every genre yet).
const playable = (id) => category(id) && songsForDay(pool, today, id).length === SONGS_PER_DAY;
const resultClass = (r) => (r.status === "correct" && r.hint ? "hinted" : r.status);

function renderChooser(suggested) {
  for (const group of ["all", "genre", "decade"]) {
    const list = $(`games-${group}`);
    list.replaceChildren();
    for (const c of CATEGORIES.filter((c) => c.group === group && playable(c.id))) {
      const saved = loadFor(c.id, songsForDay(pool, today, c.id));
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "game-tile";
      if (c.id === suggested) btn.classList.add("suggested");
      const name = Object.assign(document.createElement("span"), { className: "game-name", textContent: c.label });
      const status = document.createElement("span");
      status.className = "game-status";
      if (saved?.results.length >= SONGS_PER_DAY) {
        btn.classList.add("done");
        const score = saved.results.filter((r) => r.status === "correct").length;
        status.textContent = `${score}/10 · ${formatTime(saved.results.reduce((a, r) => a + r.ms, 0))}`;
      } else if (saved && (saved.results.length || saved.songStart)) {
        btn.classList.add("started");
        status.textContent = `Song ${saved.results.length + 1} of 10`;
      } else {
        status.textContent = c.id === suggested ? "Shared with you" : "Play";
      }
      btn.append(name, status);
      btn.addEventListener("click", () => openGame(c.id));
      list.append(btn);
    }
    const heading = list.previousElementSibling;
    if (heading?.classList.contains("games-heading")) heading.hidden = !list.children.length;
  }
}

function openGame(id) {
  selectGame(id);
  if (state.results.length >= SONGS_PER_DAY) finish();
  else showSong();
}

function showChooser(suggested) {
  clearInterval(ticker);
  state = null;
  renderChooser(suggested);
  show("intro");
}
$("games-link").addEventListener("click", (e) => { e.preventDefault(); history.replaceState(null, "", location.pathname); showChooser(); });
$("more-games-btn").addEventListener("click", () => { history.replaceState(null, "", location.pathname); showChooser(); });

// ---- play ----
let ticker = null;
const currentIndex = () => state.results.length;
const completedMs = () => state.results.reduce((a, r) => a + r.ms, 0);

function renderPips() {
  const pips = $("pips");
  pips.innerHTML = "";
  for (let i = 0; i < SONGS_PER_DAY; i++) {
    const li = document.createElement("li");
    const r = state.results[i];
    li.className = r ? resultClass(r) : i === currentIndex() ? "current" : "";
    pips.append(li);
  }
}

function tick() {
  const songMs = Date.now() - state.songStart;
  $("song-timer").textContent = formatTime(songMs);
  $("total-timer").textContent = formatTime(completedMs() + songMs);
}

/** The artist hint: a button until it's used, then the artist's name. */
function renderHint() {
  const song = songs[currentIndex()];
  const btn = $("hint-btn"), out = $("artist-hint");
  btn.hidden = state.hint;
  out.hidden = !state.hint;
  out.textContent = state.hint && song ? song.artist : "";
}

function showSong() {
  const i = currentIndex();
  if (i >= SONGS_PER_DAY) return finish();
  if (!state.songStart) { state.songStart = Date.now(); state.wrong = 0; state.hint = false; save(); }
  $("progress").textContent = `Song ${i + 1} of ${SONGS_PER_DAY}`;
  const screen = $("play-screen");
  screen.classList.remove("solved", "flicker");
  const input = $("guess-input");
  input.value = "";
  input.disabled = false;
  input.classList.remove("wrong");
  if (i === 0) feedback("", "");
  renderPips();
  renderHint();
  tick();
  clearInterval(ticker);
  ticker = setInterval(tick, 100);
  show("play");
  fitClue($("masked-title"), songs[i].masked);
  void screen.offsetWidth;
  screen.classList.add("flicker");
  $("guess-input").focus();
}

function feedback(kind, text, title = "") {
  const f = $("feedback");
  f.className = `feedback ${kind}`;
  f.textContent = text;
  if (title) {
    const b = document.createElement("strong");
    b.textContent = title;
    f.append(b);
  }
}

let advancing = false;
function advance(status) {
  if (advancing) return;
  const song = songs[currentIndex()];
  state.results.push({ status, ms: Date.now() - state.songStart, wrong: state.wrong, hint: state.hint });
  state.songStart = null;
  state.hint = false;
  save();
  clearInterval(ticker);
  const answer = `${song.title} by ${song.artist}`;
  if (status === "skipped") {
    feedback("", "Skipped. It was ", answer);
    return showSong();
  }
  // Correct: light the display green for a moment, then move on. The clock is already stopped.
  feedback("good", "Correct: ", answer);
  advancing = true;
  $("guess-input").disabled = true;
  $("hint-btn").disabled = true;
  $("play-screen").classList.add("solved");
  setTimeout(() => { advancing = false; $("hint-btn").disabled = false; showSong(); }, 650);
}

$("guess-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("guess-input");
  const guess = input.value.trim();
  if (!guess) return;
  if (advancing) return;
  if (isCorrect(guess, songs[currentIndex()])) return advance("correct");
  state.wrong++;
  save();
  feedback("bad", "Not that one. Try again, or skip it.");
  input.classList.add("wrong");
  input.classList.remove("shake"); void input.offsetWidth; input.classList.add("shake");
  input.select();
});

$("hint-btn").addEventListener("click", () => {
  if (advancing) return;
  state.hint = true;
  save();
  renderHint();
  $("guess-input").focus();
});
$("skip-btn").addEventListener("click", () => { advance("skipped"); $("guess-input").focus(); });
$("guess-input").addEventListener("input", (e) => e.target.classList.remove("wrong"));

// ---- results ----
function finish() {
  clearInterval(ticker);
  const correct = state.results.filter((r) => r.status === "correct");
  $("score").textContent = correct.length;
  $("total-time").textContent = formatTime(completedMs());
  $("avg-time").textContent = correct.length ? formatTime(correct.reduce((a, r) => a + r.ms, 0) / correct.length) : "None";
  $("best-time").textContent = correct.length ? formatTime(Math.min(...correct.map((r) => r.ms))) : "None";
  $("share-msg").textContent = "";
  $("results-title").textContent = `Today's ${game.id === "all" ? "" : `${game.label} `}songs`;

  $("result-grid").replaceChildren(...state.results.map((r) => Object.assign(document.createElement("span"), { className: resultClass(r) })));

  const list = $("result-list");
  list.innerHTML = "";
  state.results.forEach((r, i) => {
    const s = songs[i];
    const li = document.createElement("li");
    li.className = resultClass(r);
    // Laid out like a review: dot and clue, then the title, artist and year, the UK
    // certification and the time; the cover on the right.
    const outcome = r.status === "correct" ? `Got it in ${formatTime(r.ms)}${r.hint ? " · with hint" : ""}` : `Skipped after ${formatTime(r.ms)}`;
    li.innerHTML = `
      <div class="review">
        <p class="outcome"><span class="dot" aria-hidden="true"></span><span class="clue-small"></span></p>
        <p class="song"><a class="title" target="_blank" rel="noopener"></a></p>
        <p class="byline"><span class="artist"></span> <span class="year">${s.year}</span></p>
        ${s.cert ? `<p class="cert"><span class="disc" aria-hidden="true"></span><span class="cert-label"></span></p>` : ""}
        <p class="time">${outcome}</p>
        <p class="listen"></p>
      </div>
      <a class="cover" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true"></a>`;
    li.querySelector(".clue-small").textContent = s.masked;
    li.querySelector(".artist").textContent = s.artist;
    if (s.cert) {
      li.querySelector(".cert-label").textContent = `${s.cert} in the UK`;
      li.querySelector(".cert").dataset.level = /platinum/i.test(s.cert) ? "platinum" : "gold";
    }
    const cover = li.querySelector(".cover");
    cover.href = songUrl(s);
    if (s.rg) {
      const img = new Image();
      img.src = coverUrl(s, 250);
      img.srcset = `${coverUrl(s, 250)} 1x, ${coverUrl(s, 500)} 2x`;
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      img.onerror = () => img.remove(); // fall back to an empty sleeve
      cover.append(img);
    }
    const link = li.querySelector(".title");
    link.textContent = s.title;
    link.href = songUrl(s);
    link.title = `${s.title} on Last.fm`;
    const listen = li.querySelector(".listen");
    listen.append("Listen: ");
    listenLinks(s).forEach((l, j) => {
      if (j) listen.append(" · ");
      listen.append(Object.assign(document.createElement("a"), { href: l.url, textContent: l.name, target: "_blank", rel: "noopener" }));
    });
    list.append(li);
  });

  show("results");
  startCountdown();
}

function shareText() {
  const score = state.results.filter((r) => r.status === "correct").length;
  const squares = state.results.map(shareSquare);
  const grid = `${squares.slice(0, 5).join("")}\n${squares.slice(5).join("")}`;
  const name = game.id === "all" ? "" : ` ${game.label}`;
  return `MSSNG SNG VWLS${name} ${puzzleName} ${score}/10\n⏱ ${formatTime(completedMs())}\n${grid}\n${location.origin}${location.pathname}?g=${game.id}`;
}

$("share-btn").addEventListener("click", async () => {
  const text = shareText();
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      await navigator.share({ text });
      return;
    }
    await navigator.clipboard.writeText(text);
    $("share-msg").textContent = "Copied to clipboard";
  } catch {
    $("share-msg").textContent = text;
  }
});

// ---- 9pm reset ----
let countdown = null;
function startCountdown() {
  const update = () => {
    const ms = msUntilNextPuzzle();
    const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
    $("countdown").textContent = h ? `${h}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`;
  };
  update();
  clearInterval(countdown);
  countdown = setInterval(update, 1000);
}
// If the page stays open past 9pm on the choosing or results screen, load the new
// puzzles. (A game in progress is allowed to finish.)
setInterval(() => {
  if (puzzleDateKey() !== today && (!state || state.results.length === 0 || state.results.length >= SONGS_PER_DAY) && !state?.songStart) {
    location.reload();
  }
}, 15000);

// ---- boot ----
// A link with ?g=rock (from a shared result) opens on that game's results if it's done or
// carries on with it if it's started; otherwise the chooser shows it as shared with you.
const asked = new URLSearchParams(location.search).get("g");
if (asked && playable(asked)) {
  selectGame(asked);
  if (state.results.length >= SONGS_PER_DAY) finish();
  else if (state.results.length > 0 || state.songStart) showSong();
  else showChooser(asked);
} else {
  showChooser();
}
