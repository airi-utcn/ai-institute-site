import { canonical, SITE_ORIGIN, socialMetadata } from "@/lib/metadata";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import { notFound } from 'next/navigation';
import { getNewsArticleBySlug, getNewsArticles, transformNewsData, getSingleType } from '@/lib/strapi';
import NewsArticleClient from './NewsArticleClient';
import { newsPath } from '@/lib/articles';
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

export async function generateMetadata({ params }, parent) {
  const { slug } = await params;
  const locale = await getLocale();
  const articleRow = await getNewsArticleBySlug(slug, locale);
  const pageData = await getSingleType("news-page", locale);
  const article = transformNewsData(articleRow ? [articleRow] : [])[0];

  if (!article) {
    return { title: pageData?.newsTitle || 'News Article' };
  }

  const path = newsPath(slug);
  const description = article.summary || 'Read the latest news from AIRI.';
  return {
    title: `${article.title} | News`,
    description,
    alternates: canonical(path),
    ...socialMetadata(new URL(path, SITE_ORIGIN).href, {
      title: article.title,
      description,
      image: article.image,
      imageAlt: article.imageAlt,
      type: 'article',
    }, await parent),
  };
}

export default async function NewsArticlePage({ params }) {
  const { slug } = await params;
  const locale = await getLocale();
  const [articleRow, pageData] = await Promise.all([
    getNewsArticleBySlug(slug, locale),
    getSingleType("news-page", locale),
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
      <NewsArticleClient
        article={article}
        pageData={pageData}
        shareUrl={new URL(newsPath(slug), SITE_ORIGIN).href}
      />
    </>
  );
}
