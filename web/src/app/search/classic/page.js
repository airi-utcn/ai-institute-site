import { pageMetadata } from "@/lib/metadata";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import { Suspense } from "react";
import { getSingleType } from "@/lib/strapi";
import ClassicClient from "./ClassicClient";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const search = await getSingleType("search-page", locale);

  return pageMetadata({
    title: search?.classicTitle || "Search",
    description: "Search across AIRi's research, people, projects, and publications.",
    path: '/search/classic',
    locale,
  });
}

export default async function Page() {
  const locale = await getLocale();
  const searchData = await getSingleType("search-page", locale);

  return (
    <>
      <FallbackDisclaimer isFallback={searchData?._isFallback} />
      <div className="page-container">
      <div className="content-wrapper content-padding">
        <section className="card p-6 md:p-10">
          <Suspense fallback={<div className="text-center py-8 text-gray-500">Loading search...</div>}>
            <ClassicClient searchData={searchData} locale={locale} />
          </Suspense>
        </section>
      </div>
    </div>
    </>
  );
}
