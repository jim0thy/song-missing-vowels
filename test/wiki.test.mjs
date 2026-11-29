import { test } from "node:test";
import assert from "node:assert/strict";
import { plainText, artistNames, songTitle, ukCertification, songFromArticle, songsFromPlatinumList, firstTitle, splitTop, genreBuckets } from "../scripts/wiki.mjs";

test("plainText turns wikitext into plain text", () => {
  assert.equal(plainText("[[Oasis (band)|Oasis]]"), "Oasis");
  assert.equal(plainText("[[Coldplay]]<ref>{{cite web|url=x}}</ref>"), "Coldplay");
  assert.equal(plainText('"[[Wonderwall (song)|Wonderwall]]"'), '"Wonderwall"');
  assert.equal(plainText("{{sortname|Ed|Sheeran}}"), "Ed Sheeran");
  assert.equal(plainText("'''Bold''' and ''italic''<br/>next"), "Bold and italic next");
  assert.equal(plainText("Simon &amp; Garfunkel<!-- note -->"), "Simon & Garfunkel");
});

test("splitTop ignores separators inside links and templates", () => {
  assert.deepEqual(splitTop("a|[[b|c]]|{{d|e}}"), ["a", "[[b|c]]", "{{d|e}}"]);
});

test("artists come from links, or from splitting the text", () => {
  assert.deepEqual(artistNames("[[Ed Sheeran]] featuring [[Khalid (singer)|Khalid]]"), ["Ed Sheeran", "Khalid"]);
  assert.deepEqual(artistNames("Calvin Harris featuring Rihanna"), ["Calvin Harris", "Rihanna"]);
  assert.deepEqual(artistNames("[[The Killers]]"), ["The Killers"]);
});

test("article titles lose their disambiguation", () => {
  assert.equal(songTitle("Toxic (song)"), "Toxic");
  assert.equal(songTitle("Hello (Adele song)"), "Hello");
  assert.equal(songTitle("Hallelujah (Leonard Cohen song)"), "Hallelujah");
  assert.equal(songTitle("(I Can't Get No) Satisfaction"), "(I Can't Get No) Satisfaction");
  assert.equal(songTitle("Blue (Da Ba Dee)"), "Blue (Da Ba Dee)");
});

const article = `
{{Infobox song
| name = Mr. Brightside
| artist = [[The Killers]]
| album = [[Hot Fuss]]
}}
'''"Mr. Brightside"''' is a song.
{{Certification Table Top}}
{{Certification Table Entry|region=Australia|type=single|artist=The Killers|title=Mr. Brightside|award=Platinum|number=4}}
{{Certification Table Entry|region=United Kingdom|type=single|artist=Killers|title=Mr Brightside|award=Platinum|number=12|relyear=2004|certyear=2026}}
{{Certification Table Entry
| region = United Kingdom
| type = single
| award = Silver
| relyear = 2004
}}
{{Certification Table Bottom}}`;

test("a song article gives its best UK certification and release year", () => {
  assert.deepEqual(ukCertification(article), { units: 7_200_000, label: "12× Platinum", artist: "Killers", title: "Mr Brightside", year: 2004 });
  assert.deepEqual(songFromArticle("Mr. Brightside", article), {
    title: "Mr. Brightside", artist: "The Killers", artists: ["The Killers"], units: 7_200_000, cert: "12× Platinum", year: 2004, genres: [], source: "Mr. Brightside",
  });
});

test("Gold counts, Silver doesn't, and old awards used higher thresholds", () => {
  const gold = `{{Certification Table Entry|region=United Kingdom|type=single|award=Gold|relyear=1990}}`;
  assert.equal(ukCertification(gold).units, 400_000);
  assert.equal(ukCertification(gold).label, "Gold");
  const old = `{{Certification Table Entry|region=United Kingdom|type=single|award=Platinum|certyear=1977}}`;
  assert.equal(ukCertification(old).units, 1_000_000);
  assert.equal(ukCertification(`{{Certification Table Entry|region=United Kingdom|type=single|award=Silver}}`), null);
  assert.equal(ukCertification(`{{Certification Table Entry|region=United Kingdom|type=album|award=Gold}}`), null);
});

test("the article's credit is kept when the BPI spells it differently, and the earliest year wins", () => {
  const text = `{{Infobox song|name=Uptown Funk|artist=[[Mark Ronson]] featuring [[Bruno Mars]]|released={{Start date|2014|11|10}}}}
{{Certification Table Entry|region=United Kingdom|type=single|artist=Mark Ronson ft Bruno Mars|title=Uptown Funk|award=Platinum|number=8|relyear=2015}}`;
  const s = songFromArticle("Uptown Funk", text);
  assert.equal(s.artist, "Mark Ronson featuring Bruno Mars");
  assert.deepEqual(s.artists, ["Mark Ronson", "Bruno Mars"]);
  assert.equal(s.year, 2014);
  const wonderwall = `{{Infobox song|name=Wonderwall|artist=[[Oasis (band)|Oasis]]|released=30 October 1995<ref>x 2004</ref>}}
{{Certification Table Entry|region=United Kingdom|type=single|artist=Oasis|award=Platinum|number=9|relyear=2004}}`;
  assert.equal(songFromArticle("Wonderwall (song)", wonderwall).year, 1995);
  const killers = `{{Infobox song|artist=[[the Killers]]}}{{Certification Table Entry|region=United Kingdom|type=single|artist=Killers|award=Gold}}`;
  assert.equal(songFromArticle("Mr. Brightside", killers).artist, "The Killers");
});

test("another artist's certified version of a song credits that artist", () => {
  const text = `{{Infobox song|name=Hallelujah|artist=[[Leonard Cohen]]}}
{{Certification Table Entry|region=United Kingdom|type=single|artist=Alexandra Burke|title=Hallelujah|award=Platinum|number=2|relyear=2008}}`;
  const s = songFromArticle("Hallelujah (Leonard Cohen song)", text);
  assert.equal(s.title, "Hallelujah");
  assert.equal(s.artist, "Alexandra Burke");
  assert.deepEqual(s.artists, ["Alexandra Burke"]);
});

test("double A-sides use the first title", () => {
  assert.equal(firstTitle('"[[Candle in the Wind 1997]]"/"[[Something About the Way You Look Tonight]]"'), "Candle in the Wind 1997");
  assert.equal(firstTitle('"[[Wonderwall (song)|Wonderwall]]"'), "Wonderwall");
});

const list = `
==Artists with the most Multi-Platinum singles==
{| class="wikitable sortable"
! Artist !! No. of<br/>awards
|-
| [[Ed Sheeran]]
| align="left"|24
|}
==Multi-Platinum awards==
===4 Million Units===
====8× Platinum====
{| class="wikitable plainrowheaders sortable"
|-
!scope=col|Artist
!scope=col|Song
!scope=col|Date released
!scope=col|Date certified
|-
|[[Wham!]]
|"[[Last Christmas]]"
|{{Dts|1984|12}}
|{{Dts|2025|1}}
|-
| rowspan="2" |[[Ed Sheeran]]
|"[[Thinking Out Loud]]"
|{{Dts|2014|6}}
|{{Dts|2025|2}}
|-
|"[[Perfect (Ed Sheeran song)|Perfect]]"
|{{Dts|2017|3}}
|{{Dts|2025|3}}
|}
==Platinum awards==
===Released before 2000 (including streaming)===
{| class="wikitable"
|-
|[[Oasis (band)|Oasis]] || "[[Wonderwall (song)|Wonderwall]]" || {{Dts|1995|10}} || {{Dts|2014|7}}
|}
==References==`;

test("Platinum list rows get their level from the headings, with rowspans filled in", () => {
  assert.deepEqual(songsFromPlatinumList(list), [
    { title: "Last Christmas", artist: "Wham!", artists: ["Wham!"], units: 4_800_000, cert: "8× Platinum", year: 1984 },
    { title: "Thinking Out Loud", artist: "Ed Sheeran", artists: ["Ed Sheeran"], units: 4_800_000, cert: "8× Platinum", year: 2014 },
    { title: "Perfect", artist: "Ed Sheeran", artists: ["Ed Sheeran"], units: 4_800_000, cert: "8× Platinum", year: 2017 },
    { title: "Wonderwall", artist: "Oasis", artists: ["Oasis"], units: 600_000, cert: "Platinum", year: 1995 },
  ]);
});

test("pre-1989 Platinum meant a million units", () => {
  const old = `==Awards from 1973–1988 (1 million units)==
===Platinum (1973–1988)===
{| class="wikitable"
|-
|[[Wings (band)|Wings]]
|"[[Mull of Kintyre (song)|Mull of Kintyre]]"
|{{Dts|1977|11}}
|{{Dts|1977|12}}
|}`;
  const [s] = songsFromPlatinumList(old);
  assert.equal(s.units, 1_000_000);
  assert.equal(s.cert, "Platinum");
});

test("infobox genres sort songs into the game's genre buckets", () => {
  const text = `{{Infobox song|name=X|artist=[[Y]]|genre=* [[Dance-pop]]\n* [[Synth-pop]]\n* [[Alternative rock|alt rock]]|released=2010}}
{{Certification Table Entry|region=United Kingdom|type=single|artist=Y|award=Gold|relyear=2010}}`;
  assert.deepEqual(songFromArticle("X", text).genres.sort(), ["pop", "rock"]);
  assert.deepEqual(genreBuckets(["deep house", "uk garage"]), ["dance"]);
  assert.deepEqual(genreBuckets(["contemporary r&b", "hip hop"]), ["hiphop"]);
  assert.deepEqual(genreBuckets(["dance-pop"]), ["pop"]);
});
