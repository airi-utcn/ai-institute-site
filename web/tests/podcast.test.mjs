import assert from "node:assert/strict";
import test from "node:test";
import { parsePlaylistFeed, parsePlaylistId, withTranscripts } from "../src/lib/podcast.js";

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <title>AIRiTalks | The AIRi@UTCN Podcast</title>
 <entry>
  <yt:videoId>older01</yt:videoId>
  <title>Older &amp; wiser | AIRiTalks #1</title>
  <published>2026-12-19T15:27:35+00:00</published>
  <media:group>
   <media:thumbnail url="https://i2.ytimg.com/vi/older01/hqdefault.jpg" width="480" height="360"/>
   <media:description>First line
Second line</media:description>
  </media:group>
 </entry>
 <entry>
  <yt:videoId>newer02</yt:videoId>
  <title>Newest | AIRiTalks #2</title>
  <published>2027-01-10T10:00:00+00:00</published>
  <media:group>
   <media:thumbnail url="https://i2.ytimg.com/vi/newer02/hqdefault.jpg" width="480" height="360"/>
   <media:description></media:description>
  </media:group>
 </entry>
</feed>`;

test("reads the playlist id from a playlist or watch URL, or a bare id", () => {
  assert.equal(parsePlaylistId("https://www.youtube.com/watch?v=ib-93xMaEaA&list=PLcBE6vKCSGOA"), "PLcBE6vKCSGOA");
  assert.equal(parsePlaylistId("https://www.youtube.com/playlist?list=PLabc_-1"), "PLabc_-1");
  assert.equal(parsePlaylistId("PLcBE6vKCSGOA"), "PLcBE6vKCSGOA");
  assert.equal(parsePlaylistId("https://www.youtube.com/watch?v=ib-93xMaEaA"), "");
  assert.equal(parsePlaylistId(""), "");
  assert.equal(parsePlaylistId(null), "");
});

test("parses feed entries newest first with decoded text", () => {
  const episodes = parsePlaylistFeed(FEED);

  assert.deepEqual(episodes.map((e) => e.videoId), ["newer02", "older01"]);
  assert.deepEqual(episodes[1], {
    videoId: "older01",
    title: "Older & wiser | AIRiTalks #1",
    published: "2026-12-19T15:27:35+00:00",
    description: "First line\nSecond line",
    thumbnail: "https://i2.ytimg.com/vi/older01/hqdefault.jpg",
    url: "https://www.youtube.com/watch?v=older01",
  });
  assert.equal(episodes[0].description, "");
});

test("returns no episodes for empty or malformed feeds", () => {
  assert.deepEqual(parsePlaylistFeed(""), []);
  assert.deepEqual(parsePlaylistFeed("<html>not a feed</html>"), []);
});

test("attaches transcripts by video id and ignores unknown ones", () => {
  const episodes = withTranscripts(parsePlaylistFeed(FEED), [
    { videoId: "older01", transcript: "[00:02] Bună ziua" },
    { videoId: " newer02 ", transcript: "  " },
    { videoId: "missing", transcript: "ignored" },
  ]);

  assert.equal(episodes.find((e) => e.videoId === "older01").transcript, "[00:02] Bună ziua");
  assert.equal(episodes.find((e) => e.videoId === "newer02").transcript, "");
  assert.equal(episodes.length, 2);
});
