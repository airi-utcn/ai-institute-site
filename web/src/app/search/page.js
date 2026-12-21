import { pageMetadata } from "@/lib/metadata";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import { Suspense } from "react";
import { getSingleType } from "@/lib/strapi";
import ClassicClient from "./classic/ClassicClient";
import { getLocale } from "@/lib/locale";

export const metadata = pageMetadata({
  title: "Search",
  description: "Search AIRi research, people, projects, publications, events, and resources.",
  path: '/search',
});

export default async function SearchIndex() {
  const locale = await getLocale();
  const searchData = await getSingleType("search-page", locale);

  return (
    <>
      <FallbackDisclaimer isFallback={searchData._isFallback} />
      <div className="page-container">
      <div className="content-wrapper content-padding">
        <section className="card p-6 md:p-10">
          <Suspense
            fallback={
              <div className="text-center py-8 text-gray-500" role="status">
                Loading search...
              </div>
            }
          >
            <ClassicClient searchData={searchData} locale={locale} />
          </Suspense>
        </section>
      </div>
    </div>
    </>
  );
}
