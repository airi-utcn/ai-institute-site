"use client";

import ArticleDetail from "@/components/articles/ArticleDetail";

export default function AwardArticleClient({ article, pageData }) {
  return <ArticleDetail article={article} pageData={pageData} variant="awards" />;
}
