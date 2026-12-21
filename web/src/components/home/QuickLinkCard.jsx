import { StretchedLink } from "@/components/shared/StretchedLink";

/** Quick-link card used by the homepage's four primary destination cards. */
export default function QuickLinkCard({ href, title, description, icon }) {
  return (
    <article className="card card-hover p-6 group relative flex flex-col focus-within:ring-2 focus-within:ring-primary-500 focus-within:ring-offset-2 dark:focus-within:ring-offset-gray-950">
      <div className="mb-5 flex items-center justify-between">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-50 text-primary-600 transition-transform group-hover:scale-105 dark:bg-primary-900/30 dark:text-primary-400">
          <svg
            className="h-6 w-6"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            aria-hidden="true"
          >
            {icon}
          </svg>
        </span>
        <svg
          className="h-4 w-4 text-gray-400 transition-all group-hover:translate-x-0.5 group-hover:text-primary-600 dark:text-gray-500 dark:group-hover:text-primary-400"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z" />
        </svg>
      </div>
      <h3 className="heading-3 heading-accent mb-2">
        <StretchedLink href={href} className="rounded-sm">
          {title}
        </StretchedLink>
      </h3>
      <p className="text-muted text-sm leading-relaxed">{description}</p>
    </article>
  );
}
