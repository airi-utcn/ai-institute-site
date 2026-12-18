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
