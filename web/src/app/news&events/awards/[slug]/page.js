import { pageMetadata } from "@/lib/metadata";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import { notFound } from 'next/navigation';
import { getNewsArticleBySlug, getNewsArticles, transformNewsData, getSingleType } from '@/lib/strapi';
import AwardArticleClient from './AwardArticleClient';
import { awardPath } from '@/lib/articles';
import { getLocale } from "@/lib/locale";

export async function generateStaticParams() {
  try {
    const newsItems = transformNewsData(await getNewsArticles());
    return newsItems
      .filter((item) => item.slug)
      .map((item) => ({ slug: item.slug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const locale = await getLocale();
  const articleRow = await getNewsArticleBySlug(slug, locale);
  const pageData = await getSingleType("awards-page", locale);
  const article = transformNewsData(articleRow ? [articleRow] : [])[0];

  if (!article) {
    return pageMetadata({
      title: pageData?.awardsTitle || 'Awards Article',
      path: awardPath(slug),
      locale,
    });
  }

  return pageMetadata({
    title: `${article.title} | Awards`,
    description: article.summary || 'Read the latest news from AIRI.',
    path: awardPath(slug),
    image: article.image,
    imageAlt: article.imageAlt || article.title,
    type: 'article',
    locale,
  });
}

export default async function NewsArticlePage({ params }) {
  const { slug } = await params;
  const locale = await getLocale();
  const [articleRow, pageData] = await Promise.all([
    getNewsArticleBySlug(slug, locale),
    getSingleType("awards-page", locale),
  ]);

  if (!articleRow) {
    notFound();
  }

  const article = transformNewsData([articleRow])[0];

  if (!article) {
    notFound();
  }

  return (
    <>
      <FallbackDisclaimer isFallback={article._isFallback} />
      <AwardArticleClient article={article} pageData={pageData} />
    </>
  );
}
