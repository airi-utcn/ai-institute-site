import { cookies } from 'next/headers';
import ContentCard from '@/components/ContentCard';
import PageHeader from '@/components/PageHeader';
import { canonical } from '@/lib/metadata';
import { getResultCategoryLabel } from '@/lib/result';
import { getResults, transformResultData } from '@/lib/strapi';

export const metadata = {
  title: 'AI Made at AIRi',
  description: 'Explore AI models, demos, datasets, code, and other results from AIRi research projects.',
  alternates: canonical('/research/results'),
};

export default async function ResultsPage() {
  const cookieStore = await cookies();
  const locale = cookieStore.get('NEXT_LOCALE')?.value || 'en';
  const dateFormat = new Intl.DateTimeFormat(locale === 'ro' ? 'ro-RO' : 'en-US', {
    dateStyle: 'long',
    timeZone: 'UTC',
  });

  const results = transformResultData(await getResults({ locale }))
    .filter((result) => result.slug && result.projects.length > 0)
    .map((result) => ({ ...result, date: (result.publishedDate || result.publishedAt).slice(0, 10) }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));

  return (
    <div className="page-container w-full">
      <PageHeader title={metadata.title} subtitle={metadata.description} />

      {results.length ? (
        <ol className="grid-cards" aria-label="Project results, newest first">
          {results.map((result) => (
            <li key={result.slug} className="min-w-0">
              <ContentCard
                href={`/research/results/${encodeURIComponent(result.slug)}`}
                title={result.title}
                description={result.description}
                badge={getResultCategoryLabel(result.category)}
                badgeVariant="primary"
                className="block h-full break-words focus-visible:ring-2 focus-visible:ring-primary-500"
              >
                <div className="mt-4 space-y-1 text-sm text-muted">
                  <p>{result.projects.map((project) => project.title).filter(Boolean).join(', ')}</p>
                  {result.date && <time dateTime={result.date}>{dateFormat.format(new Date(result.date))}</time>}
                </div>
              </ContentCard>
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty-state">No project results have been published yet.</p>
      )}
    </div>
  );
}
