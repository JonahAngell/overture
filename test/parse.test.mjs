import test from "node:test";
import assert from "node:assert/strict";
import { parseArticle } from "../scripts/01-wiki.mjs";
import { isCastRecording, kindOf, titleMatches } from "../scripts/02-mb.mjs";
import { facetsFromCats } from "../scripts/04-build.mjs";

// An invented article in the same wikitext shapes Wikipedia uses (infobox, cast table with spans, award table with rowspans).
const WT = `{{Short description|Musical}}
{{Infobox musical
| name = The Lamplighter
| music = [[Ada Fenwick]]
| lyrics = [[Ada Fenwick]] and [[Tom Reyes (lyricist)|Tom Reyes]]
| book = Ruth Okafor
| basis = ''The Lamplighter'' by [[Someone]]
| productions = 1998 [[Broadway theatre|Broadway]]<br>2010 [[West End]]<br>2024 Broadway revival
}}
'''The Lamplighter''' is a musical.<ref>{{cite web|title=x}}</ref>
== Notable casts ==
{| class="wikitable"
!rowspan=2|Character
! Broadway
! West End
! Broadway Revival
|-
! <small>1998</small>
! <small>2010</small>
! <small>2024</small>
|-
!Wick
|align=center|[[Jamie Holt (actor)|Jamie Holt]]
|align=center|[[Priya Lane]]
| colspan="1" align="center" |[[Marco Vitti]]
|-
!Ember
|colspan=2 align=center| [[Lena Sto]]
|align=center| June Park<br>Kay Doe (u/s)
|}
== Awards and nominations ==
=== Original Broadway production ===
{| class="wikitable"
|-
! Year !! Award !! Category !! Nominee !! Result
|-
| rowspan="3" | 1999
| rowspan="2" | [[53rd Tony Awards|Tony Award]]
| colspan="2" | [[Tony Award for Best Musical|Best Musical]]
| {{won}}
|-
| [[Tony Award for Best Actor in a Musical|Best Actor in a Musical]]
| Jamie Holt
| {{nom}}
|-
| [[Drama Desk Award]] || Outstanding Musical || || {{won}}
|}
[[Category:1998 musicals]]
[[Category:Broadway musicals]]
[[Category:Rock musicals]]
[[Category:Musicals based on novels]]
[[Category:Musicals set in Chicago]]
[[Category:Musicals by Ada Fenwick]]
[[Category:Tony Award-winning musicals]]
`;

test("infobox, year and credits", () => {
  const r = parseArticle("The Lamplighter (musical)", WT);
  assert.equal(r.title, "The Lamplighter");
  assert.equal(r.year, 1998);
  assert.deepEqual(r.music.map(p => p.name), ["Ada Fenwick"]);
  assert.deepEqual(r.lyrics.map(p => p.name), ["Ada Fenwick", "Tom Reyes"]);
  assert.deepEqual(r.book.map(p => p.name), ["Ruth Okafor"]);
});

test("cast table with header rows and colspans", () => {
  const r = parseArticle("The Lamplighter (musical)", WT);
  const prods = r.casts.map(c => c.production);
  assert.deepEqual(prods, ["Broadway 1998", "West End 2010", "Broadway Revival 2024"]);
  const bway = r.casts[0].roles;
  assert.deepEqual(bway.map(x => `${x.role}:${x.name}`), ["Wick:Jamie Holt", "Ember:Lena Sto"]);
  assert.equal(bway[0].wiki, "Jamie Holt (actor)");
  const we = r.casts[1].roles.map(x => x.name);
  assert.ok(we.includes("Lena Sto"), "colspan credits both productions");
  const rev = r.casts[2].roles.map(x => x.name);
  assert.deepEqual(rev, ["Marco Vitti", "June Park", "Kay Doe"]);
});

test("award table with rowspans", () => {
  const r = parseArticle("The Lamplighter (musical)", WT);
  assert.equal(r.awards.length, 3);
  assert.deepEqual(r.awards[0], { year: 1999, award: "Tony Award", category: "Best Musical", nominee: "", won: true, production: "Original Broadway production" });
  assert.equal(r.awards[1].won, false);
  assert.equal(r.awards[1].nominee, "Jamie Holt");
  assert.equal(r.awards[2].award, "Drama Desk Award");
  assert.equal(r.awards[2].won, true);
});

test("facets from categories", () => {
  const f = facetsFromCats(parseArticle("x", WT).cats);
  assert.deepEqual(f.g, ["Rock"]);
  assert.deepEqual(f.basis, ["Novels"]);
  assert.deepEqual(f.setting, ["Chicago"]);
  assert.deepEqual(f.by, ["Ada Fenwick"]);
});

test("recording matching", () => {
  const rg = (title, artist, sec = ["Soundtrack"], primary = "Album") => ({ title, "artist-credit": [{ name: artist }], "secondary-types": sec, "primary-type": primary });
  const t = ["Company"], c = ["Stephen Sondheim"];
  assert.ok(isCastRecording(rg("Company (Original Broadway Cast Recording)", "Stephen Sondheim"), t, c));
  assert.ok(isCastRecording(rg("Company", "Original Broadway Cast", []), t, c));
  assert.ok(isCastRecording(rg("Company", "Stephen Sondheim", []), t, c));
  assert.ok(!isCastRecording(rg("Company", "Some Indie Band", []), t, c));
  assert.ok(!isCastRecording(rg("Company Flow", "Original Cast", []), t, c));
  assert.ok(!isCastRecording(rg("Company: Karaoke Tracks", "Backing Band", []), t, c));
  assert.ok(titleMatches("The Phantom of the Opera (Original London Cast)", ["The Phantom of the Opera"]));
  assert.ok(titleMatches("Phantom of the Opera", ["The Phantom of the Opera"]));
  assert.ok(!titleMatches("13人の麗しきケダモノ ORIGINAL SOUNDTRACK", ["13"]));
  assert.ok(!titleMatches("Hero (Original Soundtrack)", ["!HERO"]));
  assert.ok(titleMatches("Les Miserables (Original London Cast)", ["Les Misérables"]));
  assert.ok(titleMatches("Oklahoma! (2019 Broadway Cast Recording)", ["Oklahoma!"]));
  assert.ok(titleMatches("& Juliet (Original Broadway Cast Recording)", ["& Juliet"]));
});

test("recording kinds", () => {
  assert.equal(kindOf("Merrily We Roll Along (New Broadway Cast Recording)"), "Broadway revival");
  assert.equal(kindOf("Hamilton (Original Broadway Cast Recording)"), "Broadway");
  assert.equal(kindOf("Les Misérables (Original London Cast Recording)"), "London / West End");
  assert.equal(kindOf("Into the Woods (Original Motion Picture Soundtrack)"), "Film / TV");
  assert.equal(kindOf("Six: Live on Opening Night"), "Concert / live");
  assert.equal(kindOf("Elisabeth (Original Wien Cast)"), "International");
});
