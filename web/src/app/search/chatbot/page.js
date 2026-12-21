import { pageMetadata } from "@/lib/metadata";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import { getSingleType } from "@/lib/strapi";
import ChatbotClient from "./ChatbotClient";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const search = await getSingleType("search-page", locale);

  return pageMetadata({
    title: search?.chatbotTitle || "AIRi Chatbot",
    description: "Ask questions about AIRi's research, people, and projects using our AI-powered chatbot.",
    path: '/search/chatbot',
    locale,
  });
}

export default async function ChatbotSoon() {
  const locale = await getLocale();
  const searchData = await getSingleType("search-page", locale);

  return (
    <>
      <FallbackDisclaimer isFallback={searchData?._isFallback} />
      <div className="page-container">
      <div className="content-wrapper content-padding">
        <section className="card p-6 md:p-10">
          <ChatbotClient searchData={searchData} locale={locale} />
        </section>
      </div>
    </div>
    </>
  );
}
