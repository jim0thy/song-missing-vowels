// Entry point. GitHub Pages lets browsers cache files for ~10 minutes, so just after a
// release a browser can hold an old index.html alongside new scripts (or the reverse),
// and the game fails to start. Every file is requested with ?v=<version> to avoid
// stale scripts; if the page itself is the stale part, reload once to get a fresh copy.
const v = new URL(import.meta.url).search;
const { VERSION } = await import(`./version.js${v}`);
const pageVersion = document.documentElement.dataset.v;
const KEY = "mssng-vwls-songs:reloaded-for";

let reloaded = null;
try { reloaded = sessionStorage.getItem(KEY); } catch {}

if (pageVersion !== VERSION && pageVersion !== "dev" && reloaded !== VERSION) {
  try { sessionStorage.setItem(KEY, VERSION); } catch {}
  location.replace(`${location.pathname}?fresh=${VERSION}`);
} else {
  if (location.search.includes("fresh=")) history.replaceState(null, "", location.pathname);
  await import(`./app.js${v}`);
}
