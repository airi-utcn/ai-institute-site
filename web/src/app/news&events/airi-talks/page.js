import { pageMetadata } from "@/lib/metadata";
import { getSingleType } from "@/lib/strapi";
import { getLocale } from "@/lib/locale";
import { getPodcastEpisodes, withTranscripts } from "@/lib/podcast";
import PodcastClient from "./PodcastClient";

// Used until an editor sets the playlist link in Strapi.
const DEFAULT_PLAYLIST_URL = "https://www.youtube.com/playlist?list=PLcBE6vKCSGOA";

export async function generateMetadata() {
  const locale = await getLocale();
  const podcastPage = await getSingleType("podcast-page", locale);

  return pageMetadata({
    title: podcastPage?.title || "AIRi Talks",
    description: podcastPage?.subtitle || "AIRi Talks, the podcast of the Artificial Intelligence Research Institute at UTCN.",
    path: "/news&events/airi-talks",
    locale,
  });
}

export default async function PodcastPage() {
  const locale = await getLocale();
  const pageData = await getSingleType("podcast-page", locale);
  const playlistUrl = pageData?.playlistUrl || DEFAULT_PLAYLIST_URL;
  const episodes = withTranscripts(await getPodcastEpisodes(playlistUrl), pageData?.transcripts);

  return <PodcastClient pageData={pageData} playlistUrl={playlistUrl} episodes={episodes} locale={locale} />;
}
