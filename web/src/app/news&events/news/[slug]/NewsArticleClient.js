"use client";

import ArticleDetail from "@/components/articles/ArticleDetail";

export default function NewsArticleClient({ article, pageData, shareUrl }) {
  return (
    <ArticleDetail
      article={article}
      pageData={pageData}
      shareUrl={shareUrl}
      variant="news"
    />
  );
}
