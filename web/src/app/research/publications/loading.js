export default function PublicationsLoading() {
  return (
    <div className="page-container" aria-busy="true" aria-live="polite">
      <div className="content-wrapper content-padding">
        <div className="mb-8 space-y-3">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-gray-200 dark:bg-gray-800" />
          <div className="h-5 w-full max-w-2xl animate-pulse rounded bg-gray-100 dark:bg-gray-900" />
        </div>

        <div className="mb-6 flex flex-col gap-3 lg:flex-row">
          <div className="h-11 flex-1 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-900" />
          <div className="h-11 w-40 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-900" />
        </div>

        <div className="space-y-4">
          {Array.from({ length: 5 }).map((_, index) => (
            <div
              key={index}
              className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900"
            >
              <div className="h-5 w-3/4 animate-pulse rounded bg-gray-200 dark:bg-gray-800" />
              <div className="mt-3 h-4 w-40 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
              <div className="mt-4 h-4 w-full animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
              <div className="mt-2 h-4 w-5/6 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
