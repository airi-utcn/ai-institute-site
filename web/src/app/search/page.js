import { pageMetadata } from "@/lib/metadata";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { getSingleType } from "@/lib/strapi";
import ClassicClient from "./classic/ClassicClient";

export const metadata = pageMetadata({
  title: "Search",
  description: "Search AIRi research, people, projects, publications, events, and resources.",
  path: '/search',
});

export default async function SearchIndex() {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";
  const searchData = await getSingleType("search-page", locale);

  return (
    <>
      <FallbackDisclaimer isFallback={searchData._isFallback} />
      <div className="page-container">
      <div className="content-wrapper content-padding">
        <section className="card p-6 md:p-10">
          <Suspense fallback={<div className="text-center py-8 text-gray-500" role="status">Loading search...</div>}>
            <ClassicClient searchData={searchData} />
          </Suspense>
        </section>
      </div>
    </div>
    </>
  );
}
