import { pageMetadata } from "@/lib/metadata";
import { getSingleType } from "@/lib/strapi";
import MediaClient from "./MediaClient";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const media = await getSingleType("media-page", locale);

  const cleanDescription = (media?.headerSubtitle || "")
    .replace(/https?:\/\/[^\s]+/gi, "")
    .replace(/\s+at\s+flickr\s*:?$/i, "")
    .trim();

  return pageMetadata({
    title: media?.headerTitle || "Media Gallery",
    description:
      cleanDescription ||
      "Photos, albums on Flickr, press coverage, and media resources from AIRi at UTCN.",
    path: '/media',
    locale,
  });
}

export default async function MediaPage() {
  const locale = await getLocale();
  const media = await getSingleType("media-page", locale);

  return <MediaClient mediaData={media} locale={locale} />;
}
