import Link from "next/link";
import { FaArrowRight, FaCompass, FaHome, FaSearch } from "react-icons/fa";
import { getLocale } from "@/lib/locale";

export const metadata = {
  title: "Page not found",
  robots: { index: false, follow: false },
};

const COPY = {
  en: {
    eyebrow: "Error 404",
    title: "This page could not be found",
    description:
      "The address may have changed, or the page may no longer exist. Try a search or use one of the shortcuts below.",
    search: "Search the site",
    home: "Back to homepage",
    shortcuts: "Popular sections",
    links: [
      { href: "/people", label: "People" },
      { href: "/research/publications", label: "Publications" },
      { href: "/research/projects", label: "Projects" },
      { href: "/contact", label: "Contact" },
    ],
  },
  ro: {
    eyebrow: "Eroare 404",
    title: "Pagina nu a putut fi găsită",
    description:
      "Adresa se poate să fi fost schimbată sau pagina nu mai există. Încearcă o căutare sau folosește una dintre scurtăturile de mai jos.",
    search: "Caută pe site",
    home: "Înapoi la pagina principală",
    shortcuts: "Secțiuni populare",
    links: [
      { href: "/people", label: "Oameni" },
      { href: "/research/publications", label: "Publicații" },
      { href: "/research/projects", label: "Proiecte" },
      { href: "/contact", label: "Contact" },
    ],
  },
};

export default async function NotFound() {
  const locale = await getLocale();
  const t = locale === "ro" ? COPY.ro : COPY.en;

  return (
    <div className="page-shell flex min-h-[70vh] items-center">
      <div className="page-container w-full">
        <div className="content-wrapper content-padding mx-auto max-w-3xl text-center">
          <div className="mx-auto mb-5 inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-primary-50 text-primary-600 dark:bg-primary-950/50 dark:text-primary-300">
            <FaCompass className="h-7 w-7" aria-hidden="true" />
          </div>

          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-primary-600 dark:text-accent-400">
            {t.eyebrow}
          </p>
          <h1 className="heading-1 mt-3 text-balance">{t.title}</h1>
          <p className="text-body mx-auto mt-4 max-w-xl">{t.description}</p>

          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link href="/search" className="btn-primary gap-2">
              <FaSearch aria-hidden="true" />
              {t.search}
            </Link>
            <Link href="/" className="btn-outline gap-2">
              <FaHome aria-hidden="true" />
              {t.home}
            </Link>
          </div>

          <div className="mt-9 border-t border-gray-200 pt-7 dark:border-gray-800">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
              {t.shortcuts}
            </p>
            <ul className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2">
              {t.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-600 underline-offset-4 hover:underline dark:text-primary-400"
                  >
                    {link.label}
                    <FaArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
