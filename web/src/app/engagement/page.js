import { pageMetadata } from "@/lib/metadata";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import { Suspense } from "react";
import EngagementClient from "./EngagementClient";
import { engagementView, engagementUpdates } from "./engagementUpdates";
import CollaboratorsClient from "../collaborators/CollaboratorsClient";
import {
  getEvents, getNewsArticles, getPartners, getProjects, getSingleType,
  transformEventData, transformNewsData, transformPartnerData, transformProjectData,
} from "@/lib/strapi";
import { getLocale } from "@/lib/locale";

const DYNAMIC_ZONE_POPULATE = {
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
};

const ENGAGEMENT_PAGE_POPULATE = {
  publicContent: DYNAMIC_ZONE_POPULATE,
  academicContent: DYNAMIC_ZONE_POPULATE,
  industryContent: DYNAMIC_ZONE_POPULATE,
  highSchoolContent: DYNAMIC_ZONE_POPULATE,
};
export async function generateMetadata() {
  const locale = await getLocale();
  const engagement = await getSingleType(
    "engagement-page",
    locale,
    ENGAGEMENT_PAGE_POPULATE,
  );

  return pageMetadata({
    title: engagement?.heroTitle || "Engagement",
    description: engagement?.heroSubtitle || "Discover how AIRi engages with industry, academia, high-school students, and the public through partnerships and programs.",
    path: '/engagement',
    locale,
  });
}

export default async function EngagementPage({ searchParams }) {
  const [locale, query] = await Promise.all([getLocale(), searchParams]);
  const { activeTab, subTab, filters } = engagementView(query);

  const [strapiProjects, partnerRows, pageData, news, events] = await Promise.all([
    activeTab === "industry" && subTab === "projects" ? getProjects({ locale }) : [],
    activeTab === "partners" ? getPartners({ locale }) : [],
    getSingleType(
      "engagement-page",
      locale,
      ENGAGEMENT_PAGE_POPULATE,
    ),
    filters ? getNewsArticles({ locale, filters }) : [],
    filters ? getEvents({ locale, filters }) : [],
  ]);

  const projects = transformProjectData(strapiProjects);
  const partners = transformPartnerData(partnerRows);

  return (
    <>
      <FallbackDisclaimer isFallback={pageData?._isFallback} />
      <Suspense fallback={null}>
        <EngagementClient
          activeTab={activeTab}
          subTab={subTab}
          updates={engagementUpdates(transformNewsData(news), transformEventData(events))}
          projects={projects}
          partners={partners}
          CollaboratorsClient={CollaboratorsClient}
          pageData={pageData}
        />
      </Suspense>
    </>
  );
}
