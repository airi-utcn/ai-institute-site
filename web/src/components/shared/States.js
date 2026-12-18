/**
 * Shared empty, error and loading states used across pages and client
 * components so empty/error/loading UI stays accessible and visually
 * consistent.
 */

export function EmptyState({
  children,
  icon: Icon,
  title,
  description,
  action,
  className = "",
  role = "status",
}) {
  return (
    <div
      className={`rounded-2xl border border-dashed border-gray-200 dark:border-gray-800 p-10 text-center text-sm text-gray-500 dark:text-gray-400 ${className}`.trim()}
      role={role}
    >
      {Icon && (
        <Icon
          className="mx-auto mb-4 h-12 w-12 text-gray-300 dark:text-gray-600"
          aria-hidden="true"
        />
      )}
      {title && (
        <p className="text-base font-semibold text-gray-800 dark:text-gray-200">
          {title}
        </p>
      )}
      {description && (
        <p className={`text-sm text-gray-600 dark:text-gray-400 ${title ? "mt-2" : ""}`}>
          {description}
        </p>
      )}
      {children}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
  retryLabel = "Try again",
  action,
  className = "",
  role = "alert",
}) {
  return (
    <div
      className={`mx-auto max-w-lg rounded-2xl border border-amber-200/80 bg-amber-50 p-6 text-center text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200 ${className}`.trim()}
      role={role}
    >
      {title && <h2 className="text-base font-semibold">{title}</h2>}
      {message && <p className="mt-1 text-sm">{message}</p>}
      {(onRetry || action) && (
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          {onRetry && (
            <button type="button" onClick={onRetry} className="btn-primary">
              {retryLabel}
            </button>
          )}
          {action}
        </div>
      )}
    </div>
  );
}

export function LoadingState({ message = "Loading…", className = "" }) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-3 py-12 text-sm text-gray-500 dark:text-gray-400 ${className}`.trim()}
      role="status"
      aria-live="polite"
    >
      <span
        className="h-6 w-6 animate-spin rounded-full border-2 border-gray-300 border-t-primary-600 dark:border-gray-700 dark:border-t-primary-400"
        aria-hidden="true"
      />
      <span>{message}</span>
    </div>
  );
}

export function Skeleton({ className = "" }) {
  return (
    <span
      aria-hidden="true"
      className={`block animate-pulse rounded-lg bg-gray-200/80 dark:bg-gray-800 ${className}`.trim()}
    />
  );
}

/**
 * Shared route-level skeleton for catalog and directory pages. Keeping the
 * silhouette close to the real page avoids a blank viewport during navigation
 * and prevents the layout from jumping when content arrives.
 */
export function CatalogLoading({
  label = "Loading…",
  cards = 6,
  columns = "sm:grid-cols-2 lg:grid-cols-3",
}) {
  return (
    <div className="page-shell" aria-busy="true">
      <span className="sr-only" role="status">
        {label}
      </span>
      <div className="page-container">
        <div className="content-wrapper content-padding">
          <div className="mb-8 space-y-4">
            <Skeleton className="h-9 w-64 max-w-full" />
            <Skeleton className="h-5 w-full max-w-2xl" />
          </div>

          <div className="mb-8 flex flex-col gap-3 sm:flex-row">
            <Skeleton className="h-11 flex-1" />
            <Skeleton className="h-11 w-full sm:w-44" />
            <Skeleton className="h-11 w-full sm:w-28" />
          </div>

          <div className={`grid grid-cols-1 gap-6 ${columns}`}>
            {Array.from({ length: cards }).map((_, index) => (
              <div
                key={index}
                className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900"
              >
                <Skeleton className="aspect-video w-full rounded-xl" />
                <Skeleton className="mt-4 h-5 w-4/5" />
                <Skeleton className="mt-2 h-4 w-3/5" />
                <Skeleton className="mt-4 h-4 w-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
