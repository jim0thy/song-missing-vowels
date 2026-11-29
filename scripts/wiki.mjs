// Reading Wikipedia wikitext: pure functions with no network access, used by
// fetch-songs.mjs and covered by test/wiki.test.mjs.
//
// Two kinds of page are read:
//   * song articles, whose {{Certification Table Entry}} templates record the song's UK
//     (BPI) certification, its release year and the artist the BPI certified;
//   * the two "List of Platinum singles in the United Kingdom" pages, for songs whose
//     articles don't record a certification.

/** Split on `sep` at the top level only, not inside [[links]] or {{templates}}. */
export function splitTop(s, sep = "|") {
  const out = [];
  let depth = 0, start = 0;
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === "{{" || two === "[[") { depth++; i++; continue; }
    if ((two === "}}" || two === "]]") && depth > 0) { depth--; i++; continue; }
    if (depth === 0 && s.startsWith(sep, i)) { out.push(s.slice(start, i)); start = i + sep.length; i += sep.length - 1; }
  }
  out.push(s.slice(start));
  return out;
}

/** Every {{template}} in the text, at any depth, as { name, params, positional }. */
export function templates(text, nameRe) {
  const found = [];
  const stack = [];
  for (let i = 0; i < text.length - 1; i++) {
    if (text[i] === "{" && text[i + 1] === "{") { stack.push(i); i++; }
    else if (text[i] === "}" && text[i + 1] === "}" && stack.length) {
      const start = stack.pop();
      const inner = text.slice(start + 2, i);
      i++;
      const parts = splitTop(inner);
      const name = parts[0].trim().replace(/_/g, " ");
      if (nameRe && !nameRe.test(name)) continue;
      const params = {}, positional = [];
      for (const p of parts.slice(1)) {
        const eq = p.indexOf("=");
        if (eq > 0 && /^[\w\s-]+$/.test(p.slice(0, eq))) params[p.slice(0, eq).trim().toLowerCase()] = p.slice(eq + 1).trim();
        else positional.push(p.trim());
      }
      found.push({ name, params, positional });
    }
  }
  return found;
}

const ENTITIES = { "&nbsp;": " ", "&amp;": "&", "&ndash;": "–", "&mdash;": "—", "&quot;": '"', "&#39;": "'", "&apos;": "'" };

/** Wikitext to plain text: links become their text, templates mostly vanish. */
export function plainText(s) {
  let t = String(s ?? "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref[^>]*\/>/gi, "")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "");
  // Replace innermost templates first, until none are left.
  for (let guard = 0; guard < 20 && t.includes("{{"); guard++) {
    const next = t.replace(/\{\{([^{}]*)\}\}/g, (_, body) => {
      const parts = body.split("|").map((p) => p.trim());
      const name = parts[0].toLowerCase();
      const args = parts.slice(1).filter((p) => !/^\w+\s*=/.test(p));
      if (name === "sortname") return [args[0], args[1]].filter(Boolean).join(" ");
      if (name === "sort" || name === "lang" || name === "nowrap" || name === "noitalic" || name === "small" || name === "nobold") return args[args.length - 1] ?? "";
      return "";
    });
    if (next === t) break;
    t = next;
  }
  return t
    .replace(/\[\[(?:File|Image):[^\]]*\]\]/gi, "")
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
    .replace(/\[\[([^\]]*)\]\]/g, "$1")
    .replace(/\[https?:\/\/\S+\s([^\]]*)\]/g, "$1")
    .replace(/'''?/g, "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&[#\w]+;/g, (e) => ENTITIES[e] ?? e)
    .replace(/\s+/g, " ")
    .trim();
}

/** The artists named in an artist cell: the text of each link, or else the plain text split on "featuring", "and"… */
export function artistNames(wikitext) {
  const cleaned = String(wikitext ?? "").replace(/<ref[\s\S]*?(\/>|<\/ref>)/gi, "");
  const links = [...cleaned.matchAll(/\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g)]
    .filter((m) => !/^(File|Image|Category):/i.test(m[1]))
    .map((m) => plainText(m[2] ?? m[1]))
    .filter(Boolean);
  if (links.length) return [...new Set(links)];
  return [...new Set(splitArtists(plainText(cleaned)))];
}

/** "Ed Sheeran featuring Khalid" -> ["Ed Sheeran", "Khalid"]. */
export function splitArtists(text) {
  return String(text)
    .split(/\s+(?:featuring|feat\.?|ft\.?|with|vs\.?|x|and|&)\s+|\s*,\s*|\s*\/\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** "Wonderwall (song)", "Toxic (Britney Spears song)" -> "Wonderwall", "Toxic". */
export function songTitle(pageTitle) {
  return String(pageTitle).replace(/\s+\([^()]*\b(song|single|instrumental|composition)\)$/i, "").trim();
}

/** Units for a UK award. The thresholds were higher before 1989. */
export function ukUnits(award, number = 1, certyear) {
  const old = certyear && certyear < 1989;
  const base = { silver: old ? 250_000 : 200_000, gold: old ? 500_000 : 400_000, platinum: old ? 1_000_000 : 600_000 }[award.toLowerCase()];
  return base ? base * number : 0;
}

export function certLabel(award, number = 1) {
  const a = award[0].toUpperCase() + award.slice(1).toLowerCase();
  return number > 1 ? `${number}× ${a}` : a;
}

const int = (s) => { const n = parseInt(String(s ?? "").replace(/[^\d]/g, ""), 10); return Number.isFinite(n) ? n : undefined; };

/**
 * The best UK single certification recorded in an article, or null.
 * Articles about songs that several artists had hits with (e.g. "Hallelujah") can have
 * several UK entries; the highest one wins.
 */
export function ukCertification(wikitext) {
  let best = null;
  for (const { params: p } of templates(wikitext, /^certification table entry$/i)) {
    if (!/^(united kingdom|uk)$/i.test(plainText(p.region))) continue;
    const type = plainText(p.type).toLowerCase();
    if (type && type !== "single" && type !== "song") continue;
    const award = plainText(p.award).toLowerCase();
    if (award !== "gold" && award !== "platinum") continue;
    const number = int(p.number) ?? 1;
    const certyear = int(p.certyear);
    const units = ukUnits(award, number, certyear);
    if (!best || units > best.units) {
      best = { units, label: certLabel(award, number), artist: plainText(p.artist), title: plainText(p.title), year: int(p.relyear) };
    }
  }
  return best;
}

/**
 * Genre names from an infobox's genre field, lower case: each link's text and target, or
 * the plain text split on commas and line breaks ("[[Pop music|pop]]" -> "pop", "pop music").
 */
export function genreNames(wikitext) {
  const text = String(wikitext ?? "").replace(/<ref[\s\S]*?(\/>|<\/ref>)/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  const names = [];
  for (const m of text.matchAll(/\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g)) {
    if (/^(File|Image|Category):/i.test(m[1])) continue;
    names.push(m[1], m[2] ?? "");
  }
  if (!names.length) names.push(...plainText(text).split(/\s*[,;\n•·]\s*/));
  return [...new Set(names.map((n) => plainText(n).toLowerCase().replace(/\s*\(.*\)$/, "").trim()).filter(Boolean))];
}

/** The game's genre buckets, and the Wikipedia genres that count for each. */
const BUCKETS = [
  ["pop", /(^|[\s-])pop($|[\s-])|synth-?pop|electropop|europop|bubblegum/],
  ["rock", /rock|indie|alternative|punk|grunge|britpop|metal|emo\b|shoegaze|new wave|madchester|psychedeli/],
  ["hiphop", /hip[\s-]?hop|\brap\b|\btrap\b|grime|\bdrill\b|r&b|rhythm and blues|\bsoul\b|\bfunk\b|new jack swing|afro(beats?|swing|pop)|dancehall|reggaeton/],
  ["dance", /house|techno|trance|\bedm\b|electronic|electro\b|electronica|^dance|dance music|disco|eurodance|hi-nrg|drum and bass|jungle|dubstep|big beat|bassline|breakbeat|hardcore(?! punk)|\brave\b|uk garage|speed garage|2-step|eurobeat|italo/],
];

/** Which of the game's genres a song belongs to, from its Wikipedia genres. */
export function genreBuckets(names) {
  const out = [];
  for (const [id, re] of BUCKETS) if (names.some((n) => re.test(n) && !(id === "dance" && /dance-pop|dance pop|dance-rock|dance-punk/.test(n) && !/house|disco|electronic/.test(n)))) out.push(id);
  return out;
}

/** The song's infobox, if it has one: { name, artist (wikitext), year (first release), genres }. */
export function songInfobox(wikitext) {
  const box = templates(wikitext, /^infobox (song|single)\b/i)[0];
  if (!box) return null;
  // Read the year from the raw value: it's often inside {{Start date|1995|10|30}}.
  const year = int(String(box.params.released ?? "").replace(/<ref[\s\S]*?(\/>|<\/ref>)/gi, "").match(/\b(1[89]|20)\d\d\b/)?.[0]);
  return { name: plainText(box.params.name).replace(/^"|"$/g, ""), artist: box.params.artist ?? "", year, genres: genreNames(box.params.genre) };
}

const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/^the\s+/, "").replace(/[^a-z0-9]/g, "");

/**
 * A song from its article: title, artist (as credited), artists (for keeping one artist
 * per day), UK certification and release year. Null if it has no UK Gold or Platinum.
 */
export function songFromArticle(pageTitle, wikitext) {
  const cert = ukCertification(wikitext);
  if (!cert) return null;
  const box = songInfobox(wikitext);
  const title = songTitle(pageTitle);
  let artist = box ? plainText(box.artist) : "";
  let artists = box ? artistNames(box.artist) : [];
  // The BPI credits the artist its own way ("Mark Ronson ft Bruno Mars", "Killers"), so keep
  // the article's credit unless none of the certified artists is in it: then the
  // certification is for another artist's version of the song (Alexandra Burke's "Hallelujah").
  const certified = cert.artist ? splitArtists(cert.artist) : [];
  const same = certified.some((c) => artists.some((a) => norm(a) === norm(c)) || norm(artist).includes(norm(c)));
  let year = earliest(box?.year, cert.year);
  if (certified.length && (!artist || !same)) {
    artist = cert.artist;
    artists = certified;
    year = cert.year; // the infobox's date is for the original version
  }
  if (!artist) return null;
  return { title, artist: capitalise(artist), artists: artists.map(capitalise), units: cert.units, cert: cert.label, year, genres: genreBuckets(box?.genres ?? []), source: pageTitle };
}

/** Wikipedia writes "the Killers" mid-sentence; as a credit on its own it's "The Killers". */
const capitalise = (s) => s.replace(/^the\b/, "The");

/** The earliest of the years given (the BPI's "relyear" is often a later reissue). */
export function earliest(...years) {
  const ys = years.filter((y) => Number.isInteger(y) && y > 1800);
  return ys.length ? Math.min(...ys) : undefined;
}

/** The value of a table cell, without attributes like `rowspan="2" align="left"|`. */
function cellParts(cell) {
  const parts = splitTop(cell);
  let attrs = "", value = cell;
  if (parts.length > 1 && /^\s*([\w-]+\s*=\s*("[^"]*"|'[^']*'|[^\s"']+)\s*)+$/.test(parts[0])) {
    attrs = parts[0];
    value = parts.slice(1).join("|");
  }
  const rowspan = int(attrs.match(/rowspan\s*=\s*["']?(\d+)/i)?.[1]) ?? 1;
  return { value: value.replace(/^\s*\|+/, "").trim(), rowspan };
}

/** Rows of every wikitable in the text, with rowspans filled in: [{ heading, cells }]. */
export function tableRows(wikitext) {
  const rows = [];
  let heading = [], table = null, row = null;
  const endRow = () => {
    if (!table || !row) return;
    const cells = [];
    let col = 0;
    const fillCarried = () => {
      while (table.carry[col]?.left > 0) { cells.push(table.carry[col].value); table.carry[col].left--; col++; }
    };
    for (const raw of row.cells) {
      fillCarried();
      const { value, rowspan } = cellParts(raw);
      cells.push(value);
      table.carry[col] = rowspan > 1 ? { value, left: rowspan - 1 } : undefined;
      col++;
    }
    fillCarried();
    if (row.cells.length) rows.push({ heading: [...heading], cells });
    row = null;
  };
  for (const raw of wikitext.split("\n")) {
    const line = raw.trim();
    const h = line.match(/^(={2,6})\s*(.*?)\s*\1$/);
    if (h && !table) { heading = [...heading.slice(0, h[1].length - 2), plainText(h[2])]; continue; }
    if (line.startsWith("{|")) { table = { carry: [] }; row = { cells: [] }; continue; }
    if (!table) continue;
    if (line.startsWith("|}")) { endRow(); table = null; continue; }
    if (line.startsWith("|-")) { endRow(); row = { cells: [] }; continue; }
    if (line.startsWith("|+") || line.startsWith("!")) continue;
    if (line.startsWith("|")) {
      row ??= { cells: [] };
      row.cells.push(...splitTop(line.slice(1), "||"));
    } else if (row?.cells.length && line) {
      row.cells[row.cells.length - 1] += "\n" + line; // a cell continued onto the next line
    }
  }
  return rows;
}

/** The first quoted title in a song cell: `"[[A (song)|A]]"/"[[B]]"` -> "A". */
export function firstTitle(cell) {
  const plain = plainText(cell);
  const m = plain.match(/^"(.+?)"(?=\s*(?:\/|$|\(|\[|&|and\b|,))/);
  return (m ? m[1] : plain.replace(/^"|"$/g, "")).trim();
}

/**
 * Songs from a "List of Platinum singles in the United Kingdom" page. The level comes
 * from the section headings ("4× Platinum", "Platinum awards"); before 1989 Platinum
 * meant 1,000,000 units rather than 600,000.
 */
export function songsFromPlatinumList(wikitext) {
  const out = [];
  for (const { heading, cells } of tableRows(wikitext)) {
    if (cells.length < 3 || heading.some((h) => /artists with the most/i.test(h))) continue;
    let number = null;
    for (const h of heading) {
      const m = h.match(/^(\d+)×\s*Platinum/i);
      if (m) number = Number(m[1]);
      else if (/^Platinum\b/i.test(h)) number = 1;
    }
    if (!number) continue;
    const old = heading.some((h) => /1973.?1988|1 million units/i.test(h));
    const title = firstTitle(cells[1]);
    const year = int(cells[2].match(/\d{4}/)?.[0]);
    const artist = plainText(cells[0]);
    if (!title || !artist) continue;
    out.push({
      title, artist, artists: artistNames(cells[0]),
      units: number * (old ? 1_000_000 : 600_000), cert: certLabel("platinum", number), year,
    });
  }
  return out;
}
