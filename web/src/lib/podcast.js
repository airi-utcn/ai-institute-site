// AIRi Talks episodes come from the public RSS feed of the YouTube playlist,
// so editors only set the playlist link in Strapi. The feed needs no API key
// and lists the 15 most recent videos.

const FEED_URL = "https://www.youtube.com/feeds/videos.xml?playlist_id=";
const PLAYLIST_ID = /^[A-Za-z0-9_-]+$/;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, code) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()];
    const value = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return String.fromCodePoint(value);
  });
}

function tag(xml, name) {
  const match = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return match ? decode(match[1]).trim() : "";
}

export function parsePlaylistId(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return "";
  if (PLAYLIST_ID.test(text)) return text;
  try {
    const id = new URL(text).searchParams.get("list") || "";
    return PLAYLIST_ID.test(id) ? id : "";
  } catch {
    return "";
  }
}

export function parsePlaylistFeed(xml) {
  const entries = typeof xml === "string" ? xml.match(/<entry>[\s\S]*?<\/entry>/g) || [] : [];

  return entries
    .map((entry) => {
      const videoId = tag(entry, "yt:videoId");
      return {
        videoId,
        title: tag(entry, "title"),
        published: tag(entry, "published"),
        description: tag(entry, "media:description"),
        thumbnail: entry.match(/<media:thumbnail url="([^"]+)"/)?.[1] || "",
        url: `https://www.youtube.com/watch?v=${videoId}`,
      };
    })
    .filter((episode) => episode.videoId)
    .sort((a, b) => b.published.localeCompare(a.published));
}

export function withTranscripts(episodes, transcripts = []) {
  const byVideo = new Map(
    (transcripts || []).map((item) => [String(item?.videoId || "").trim(), String(item?.transcript || "").trim()]),
  );
  return episodes.map((episode) => ({ ...episode, transcript: byVideo.get(episode.videoId) || "" }));
}

export async function getPodcastEpisodes(playlistUrl) {
  const playlistId = parsePlaylistId(playlistUrl);
  if (!playlistId) return [];
  try {
    const res = await fetch(FEED_URL + playlistId, { next: { revalidate: 3600 } });
    if (!res.ok) return [];
    return parsePlaylistFeed(await res.text());
  } catch (error) {
    console.error("Failed to fetch the AIRi Talks playlist feed:", error);
    return [];
  }
}
