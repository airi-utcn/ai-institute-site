import { pageMetadata } from "@/lib/metadata";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import { getSingleType } from "@/lib/strapi";
import Client from "./Client";
import { getLocale } from "@/lib/locale";

const REGULATIONS_PAGE_POPULATE = {
  content: {
    on: {
      "shared.cta": {},
      "shared.focus-item": {},
      "shared.card": {
        populate: {
          image: {},
        },
      },
      "shared.card-grid": {
        populate: {
          cards: {
            populate: {
              image: {},
            },
          },
        },
      },
      "shared.rich-text": {},
      "shared.quote": {},
      "shared.section": {
        populate: {
          media: {},
        },
      },
      "shared.media": {
        populate: {
          file: {},
        },
      },
      "shared.slider": {
        populate: {
          files: {},
        },
      },
      "shared.separator": {},
    },
  },
};

async function getPageData(locale) {
  const [regulations, about] = await Promise.all([
    getSingleType("regulations-page", locale, REGULATIONS_PAGE_POPULATE),
    getSingleType("about-page", locale),
  ]);

  return { regulations, about };
}

export async function generateMetadata() {
  const locale = await getLocale();
  const { regulations, about } = await getPageData(locale);

  return pageMetadata({
    title:
      regulations?.title ||
      about?.regulationsTitle ||
      "Procedures & Regulations",
    description:
      regulations?.subtitle ||
      "Rules, guidelines, and operational procedures governing AIRi at UTCN.",
    path: "/about/procedures-regulations",
    locale,
  });
}

export default async function RegulationsPage() {
  const locale = await getLocale();
  const { regulations, about } = await getPageData(locale);

  return (
    <>
      <FallbackDisclaimer isFallback={regulations?._isFallback} />
      <Client pageData={regulations} legacyData={about} />
    </>
  );
}
