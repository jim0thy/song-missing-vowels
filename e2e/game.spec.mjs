// Plays the game the way a player does, with the songs really dealt for the day.
import { test, expect, open, share, expectFits } from "./helpers.mjs";
import { SONGS } from "../src/songs.js";
import { preparePool, songsForDay, dayNumber, CATEGORIES } from "../src/core.js";

const DAY = "2026-12-28";
const NOON = `${DAY}T12:00:00Z`;
const pool = preparePool(SONGS);
const songs = songsForDay(pool, DAY);
const label = `#${dayNumber(DAY)}`;
const all = CATEGORIES.find((c) => c.id === "all").label;
const rock = CATEGORIES.find((c) => c.id === "rock").label;

const tile = (page, name) => page.locator(".game-tile", { has: page.getByText(name, { exact: true }) });
const onSong = (page, n) => expect(page.locator("#progress")).toHaveText(`Song ${n} of 10`);
const guess = async (page, text) => {
  await page.locator("#guess-input").fill(text);
  await page.getByRole("button", { name: "Guess" }).click();
};
const skipFrom = async (page, first) => {
  for (let n = first; n <= 10; n++) {
    await onSong(page, n);
    await page.getByRole("button", { name: "Skip" }).click();
  }
};

test("every game is offered", async ({ page }) => {
  await open(page, NOON);
  await expect(page.locator("#puzzle-label")).toHaveText(label);
  await expect(page.locator(".game-tile .game-name")).toHaveText(CATEGORIES.map((c) => c.label));
  await expectFits(page);
});

test("a perfect game: ten right answers, then the score, the songs and the share text", async ({ page }) => {
  await open(page, NOON);
  await tile(page, all).click();
  for (const [i, song] of songs.entries()) {
    await onSong(page, i + 1);
    await expect(page.locator("#masked-title")).toHaveText(song.masked);
    await expectFits(page);
    await guess(page, song.title);
    await expect(page.locator("#feedback")).toHaveText(`Correct: ${song.title} by ${song.artist}`);
  }
  await expect(page.locator("#score")).toHaveText("10");
  await expect(page.locator("#result-list .title")).toHaveText(songs.map((s) => s.title));
  await expect(page.locator("#result-list .artist")).toHaveText(songs.map((s) => s.artist));
  await expectFits(page);
  const text = await share(page);
  expect(text).toMatch(new RegExp(`^MSSNG SNG VWLS ${label} 10/10\n⏱ \\d\\d:\\d\\d\\.\\d\n🟩{5}\n🟩{5}\nhttp`, "u"));
  expect(text).toMatch(/\/song-missing-vowels\/\?g=all$/);
});

test("the artist hint, a wrong answer and a skip all show in the result", async ({ page }) => {
  await open(page, NOON);
  await tile(page, all).click();
  await expect(page.locator("#artist-hint")).toBeHidden();
  await page.getByRole("button", { name: "Show the artist" }).click();
  await expect(page.locator("#artist-hint")).toHaveText(songs[0].artist);
  await guess(page, "Not This Song");
  await expect(page.locator("#feedback")).toHaveText("Not that one. Try again, or skip it.");
  await guess(page, songs[0].title.toLowerCase());
  await onSong(page, 2);
  await expect(page.locator("#artist-hint")).toBeHidden(); // the hint is for one song only
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.locator("#feedback")).toHaveText(`Skipped. It was ${songs[1].title} by ${songs[1].artist}`);
  await skipFrom(page, 3);
  await expect(page.locator("#score")).toHaveText("1");
  await expect(page.locator("#result-list .time").first()).toContainText("with hint");
  expect((await share(page)).split("\n").slice(2, 4)).toEqual(["🟨⬜⬜⬜⬜", "⬜⬜⬜⬜⬜"]);
});

test("each game keeps its own songs and progress", async ({ page }) => {
  await open(page, NOON);
  await tile(page, rock).click();
  await expect(page.locator("#masked-title")).toHaveText(songsForDay(pool, DAY, "rock")[0].masked);
  await page.getByRole("button", { name: "Skip" }).click();
  await onSong(page, 2);
  await page.locator("#games-link").click();
  await expect(tile(page, rock).locator(".game-status")).toHaveText("Song 2 of 10");
  await expect(tile(page, all).locator(".game-status")).toHaveText("Play");
  await tile(page, rock).click();
  await skipFrom(page, 2);
  await expect(page.locator("#results-title")).toHaveText(`Today's ${rock} songs`);
  expect(await share(page)).toContain(`MSSNG SNG VWLS ${rock} ${label} 0/10`);
  await page.getByRole("button", { name: "Play another game" }).click();
  await expect(tile(page, rock).locator(".game-status")).toHaveText(/^0\/10 · /);
});

test("a shared link points out its game, and carries on with one that's started", async ({ page }) => {
  await open(page, NOON, "./?g=rock");
  await expect(tile(page, rock).locator(".game-status")).toHaveText("Shared with you");
  await tile(page, rock).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await onSong(page, 2);
  await page.reload();
  await onSong(page, 2);
});

test("a link to a game that doesn't exist shows the chooser", async ({ page }) => {
  await open(page, NOON, "./?g=polka");
  await expect(tile(page, all)).toBeVisible();
});

test("at 9pm a finished game gives way to the next puzzles", async ({ page }) => {
  await open(page, `${DAY}T20:58:00Z`);
  await tile(page, all).click();
  await skipFrom(page, 1);
  await expect(page.locator("#countdown")).toHaveText(/^1m \d+s$/);
  await page.clock.fastForward(3 * 60_000);
  await expect(page.locator("#puzzle-label")).toHaveText(`#${dayNumber(DAY) + 1}`);
  await expect(tile(page, all).locator(".game-status")).toHaveText(/^(Play|Shared with you)$/);
});
