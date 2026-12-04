import Link from "next/link";
import { FaArrowDown, FaArrowRight, FaExternalLinkAlt, FaFlask, FaGraduationCap, FaNewspaper } from "react-icons/fa";
import SmartMediaImage from "@/components/shared/SmartMediaImage";
import { groupCareerNews } from "@/lib/careers";

const PORTAL_URL = "https://ro.utcluj.ro/opportunities";
const DEFAULT_PATHWAY_LABELS = {
  careersUndergrad: "As an Undergraduate Student",
  careersPostgrad: "As a Post-Graduate Student",
  careersPostdoc: "As a Postdoctoral Researcher",
  careersVisiting: "As a Visiting Researcher",
  careersSoftwareEngineer: "As a Software Engineer",
};

const COPY = {
  en: {
    title: "Career Opportunities",
    subtitle: "Explore research opportunities at AIRi and the Technical University of Cluj-Napoca.",
    portal: "Browse UTCN research opportunities",
    pathways: "Research and career pathways",
    students: "Students",
    researchers: "Researchers and engineers",
    undergrad: "Undergraduate research",
    postgrad: "Master’s and PhD research",
    postdoc: "Postdoctoral research",
    visiting: "Visiting researchers and faculty",
    engineering: "Software and machine learning engineering",
    announcements: "Career announcements",
    empty: "No career announcements have been published yet.",
    open: "Open opportunities",
    noOpen: "There are no opportunities with an open application deadline right now.",
    withoutDeadline: "Announcements without a deadline",
    archive: "Past opportunities",
    deadline: "Deadline",
    closed: "Closed",
    read: "Read announcement",
    apply: "Apply",
  },
  ro: {
    title: "Oportunități de carieră",
    subtitle: "Explorează oportunitățile de cercetare la AIRi și la Universitatea Tehnică din Cluj-Napoca.",
    portal: "Vezi oportunitățile de cercetare la UTCN",
    pathways: "Parcursuri de cercetare și carieră",
    students: "Studenți",
    researchers: "Cercetători și ingineri",
    undergrad: "Cercetare la nivel de licență",
    postgrad: "Cercetare la masterat și doctorat",
    postdoc: "Cercetare postdoctorală",
    visiting: "Cercetători și cadre didactice invitate",
    engineering: "Inginerie software și învățare automată",
    announcements: "Anunțuri de carieră",
    empty: "Momentan nu sunt publicate anunțuri de carieră.",
    open: "Oportunități active",
    noOpen: "Momentan nu sunt oportunități cu termen de aplicare deschis.",
    withoutDeadline: "Anunțuri fără termen-limită",
    archive: "Oportunități încheiate",
    deadline: "Termen-limită",
    closed: "Închis",
    read: "Citește anunțul",
    apply: "Aplică",
  },
};

function withoutPortalUrl(text) {
  return text?.replace(/(?:\s*:\s*)?https?:\/\/ro\.utcluj\.ro\/?(?=\s|$)/gi, "").trim();
}

function CareerNewsList({ articles, copy, formatDate, archived = false }) {
  return (
    <ul className="divide-y divide-gray-200 rounded-2xl border border-gray-200 dark:divide-gray-800 dark:border-gray-800">
      {articles.map((article) => {
        const href = "/news&events/news/" + encodeURIComponent(article.slug);

        return (
          <li key={article.slug} className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:px-6">
            <div className="flex min-w-0 flex-1 items-start gap-3 sm:gap-5">
              {article.image && (
                <div className="w-16 shrink-0 sm:w-24">
                  <SmartMediaImage
                    src={article.image}
                    srcSet={article.imageSrcSet}
                    focalPoint={article.focalPoint}
                    aspectRatio="aspect-square sm:aspect-[4/3]"
                    className="rounded-lg"
                    sizes="(min-width: 640px) 96px, 64px"
                    fallback={<FaNewspaper aria-hidden="true" className="text-gray-400 dark:text-gray-500" />}
                  />
                </div>
              )}
              <div className="min-w-0">
                {article.applicationDeadline ? (
                  <p className="mb-1 text-xs font-medium text-muted">
                    {archived ? copy.closed : copy.deadline}{" "}
                    <time dateTime={article.applicationDeadline}>{formatDate(article.applicationDeadline)}</time>
                  </p>
                ) : article.date && (
                  <time dateTime={article.date.slice(0, 10)} className="mb-1 block text-xs font-medium text-muted">
                    {formatDate(article.date)}
                  </time>
                )}
                <h4 className="break-words text-base font-semibold text-gray-900 dark:text-gray-100 sm:text-lg">
                  {article.applicationUrl ? (
                    <Link href={href} className="hover:text-primary-700 dark:hover:text-accent-400">{article.title}</Link>
                  ) : article.title}
                </h4>
                {article.summary && <p className="mt-1 line-clamp-2 text-sm text-muted">{article.summary}</p>}
              </div>
            </div>
            {article.applicationUrl ? (
              <a href={article.applicationUrl} className="btn-primary shrink-0 gap-2 self-start sm:self-center" aria-label={`${copy.apply} – ${article.title}`}>
                {copy.apply}
                <FaExternalLinkAlt aria-hidden="true" className="shrink-0" />
              </a>
            ) : (
              <Link href={href} className="link inline-flex shrink-0 items-center gap-2 text-sm font-semibold" aria-label={`${copy.read} – ${article.title}`}>
                {copy.read}
                <FaArrowRight aria-hidden="true" className="shrink-0" />
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function CareerClient({ pageData, careerNews = [], locale = "en" }) {
  const copy = locale === "ro" ? COPY.ro : COPY.en;
  const title = pageData?.careersTitle || copy.title;
  const subtitle = withoutPortalUrl(pageData?.careersSubtitle) || copy.subtitle;
  const announcementsTitle = pageData?.careersNewsTitle || copy.announcements;
  const emptyText = withoutPortalUrl(pageData?.careersComingSoon) || copy.empty;
  const dateFormatter = new Intl.DateTimeFormat(locale === "ro" ? "ro" : "en", { dateStyle: "medium", timeZone: "UTC" });
  const formatDate = (date) => dateFormatter.format(new Date(date));
  const { open, withoutDeadline, archive } = groupCareerNews(careerNews);
  const groups = [
    {
      title: copy.students,
      icon: FaGraduationCap,
      pathways: [
        ["careersUndergrad", copy.undergrad],
        ["careersPostgrad", copy.postgrad],
      ],
    },
    {
      title: copy.researchers,
      icon: FaFlask,
      pathways: [
        ["careersPostdoc", copy.postdoc],
        ["careersVisiting", copy.visiting],
        ["careersSoftwareEngineer", copy.engineering],
      ],
    },
  ];

  return (
    <div className="min-h-screen bg-white dark:bg-[#0a0a0a]">
      <header className="border-b border-primary-100 bg-gradient-to-b from-primary-50 via-white to-white dark:border-gray-800 dark:from-gray-900 dark:via-[#0a0a0a] dark:to-[#0a0a0a]">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
          <h1 className="heading-1 heading-accent">{title}</h1>
          <p className="text-body mt-4 max-w-2xl sm:text-lg">{subtitle}</p>
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-4">
            <a href={PORTAL_URL} className="btn-primary gap-2">
              {copy.portal}
              <FaExternalLinkAlt aria-hidden="true" className="shrink-0" />
            </a>
            {careerNews.length > 0 && (
              <a href="#open-positions" className="link inline-flex items-center gap-2 text-sm font-semibold">
                {announcementsTitle}
                <FaArrowDown aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </header>

      <section id="open-positions" aria-labelledby="career-news-title" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-10 sm:px-6 lg:px-8">
        <h2 id="career-news-title" className="heading-2 mb-5">{announcementsTitle}</h2>
        {careerNews.length > 0 ? (
          <div className="space-y-8">
            <div>
              <h3 className="heading-3 mb-3">{copy.open}</h3>
              {open.length ? (
                <CareerNewsList articles={open} copy={copy} formatDate={formatDate} />
              ) : (
                <p className="card p-5 text-muted">{copy.noOpen}</p>
              )}
            </div>
            {withoutDeadline.length > 0 && (
              <div>
                <h3 className="heading-3 mb-3">{copy.withoutDeadline}</h3>
                <CareerNewsList articles={withoutDeadline} copy={copy} formatDate={formatDate} />
              </div>
            )}
            {archive.length > 0 && (
              <details className="card p-4 sm:p-5">
                <summary className="cursor-pointer font-semibold">
                  <h3 className="inline">{copy.archive} <span className="font-normal text-muted">({archive.length})</span></h3>
                </summary>
                <div className="mt-4">
                  <CareerNewsList articles={archive} copy={copy} formatDate={formatDate} archived />
                </div>
              </details>
            )}
          </div>
        ) : (
          <p className="card p-5 text-muted sm:p-6">{emptyText}</p>
        )}
      </section>

      <section aria-labelledby="career-pathways-title" className="border-b border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900/40">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
          <h2 id="career-pathways-title" className="heading-2 mb-5">{copy.pathways}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {groups.map(({ title: groupTitle, icon: Icon, pathways }) => (
              <article key={groupTitle} className="card p-5 sm:p-6">
                <div className="flex items-center gap-3">
                  <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300">
                    <Icon aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-semibold sm:text-xl">{groupTitle}</h3>
                </div>
                <ul className="mt-4 divide-y divide-gray-100 border-t border-gray-100 dark:divide-gray-800 dark:border-gray-800">
                  {pathways.map(([field, fallback]) => {
                    const label = pageData?.[field];
                    return (
                      <li key={field} className="py-2.5 text-sm text-gray-700 dark:text-gray-300 sm:text-base">
                        {label && label !== DEFAULT_PATHWAY_LABELS[field] ? label : fallback}
                      </li>
                    );
                  })}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

    </div>
  );
}
