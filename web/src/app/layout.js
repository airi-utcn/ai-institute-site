import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { cookies } from "next/headers";
import ThemeProvider from "@/components/ThemeProvider";
import RouteShell from "@/components/RouteShell";
import PreviewBanner from "@/components/PreviewBanner";
import { JsonLd, organizationJsonLd, websiteJsonLd } from "@/lib/jsonld";
import { getGlobal } from "@/lib/strapi";
import { SITE_ORIGIN } from "@/lib/metadata";
import { LocaleProvider } from "@/context/LocaleContext";
import Script from "next/script";
import { DARK_THEME, LIGHT_THEME, THEME_KEY } from "@/lib/theme";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata() {
  const cookieStore = await cookies();
  const locale = cookieStore.get('NEXT_LOCALE')?.value || 'en';
  const globalData = await getGlobal(locale);

  const title = globalData?.siteName || "AIRi @ UTCN";
  const description =
    globalData?.siteDescription ||
    "The Artificial Intelligence Research Institute (AIRi) at the Technical University of Cluj-Napoca advances research, innovation, and interdisciplinary collaboration in AI across healthcare, industry, energy, and education.";

  return {
    metadataBase: new URL(SITE_ORIGIN),
    title: {
      template: `%s | ${title}`,
      default: `${title} – Artificial Intelligence Research Institute`,
    },
    description,
    openGraph: {
      type: "website",
      locale: locale === 'en' ? 'en_US' : `${locale}_${locale.toUpperCase()}`,
      siteName: title,
      title: `${title} – Artificial Intelligence Research Institute`,
      description,
      url: SITE_ORIGIN,
      images: [
        {
          url: "/homepage/hero5-og.jpg",
          width: 1200,
          height: 630,
          alt: `${title} – Artificial Intelligence Research Institute at UTCN`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} – Artificial Intelligence Research Institute`,
      description,
      images: ["/homepage/hero5-og.jpg"],
    },
    alternates: {
      types: {
        'application/rss+xml': '/rss.xml',
      },
    },
  };
}

// Always render routes on-demand so Strapi data is fetched at first access.
export const dynamic = "force-dynamic";
// Allow each fetch to choose its cache mode. fetchAPI uses force-cache for
// ordinary visitors and no-store for preview sessions; "force-cache" here
// would silently turn preview requests back into shared cached responses.
export const fetchCache = "default-cache";

export default async function RootLayout({ children }) {
  const cookieStore = await cookies();
  const locale = cookieStore.get('NEXT_LOCALE')?.value || 'en';

  // Fetch Strapi global data for navbar, footer, metadata
  const globalData = await getGlobal(locale);

  return (
    // `data-scroll-behavior="smooth"` lets Next temporarily switch to instant
    // scrolling while it jumps to the top on navigation or restores the
    // previous position on Back. Without it, the global `scroll-behavior:
    // smooth` turns those jumps into animations that late layout/image work
    // can interrupt, leaving the page stuck partway down.
    <html
      lang={locale}
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable}`}
      data-scroll-behavior="smooth"
    >
      <body className="antialiased min-h-screen flex flex-col bg-gray-50 text-gray-900 dark:bg-gray-950 dark:text-gray-100">
        <PreviewBanner />
        <Script
          id="theme-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              try {
                const stored = localStorage.getItem(${JSON.stringify(THEME_KEY)});
                const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                const isDark = stored === ${JSON.stringify(DARK_THEME)}
                  || (stored !== ${JSON.stringify(LIGHT_THEME)} && prefersDark);
                document.documentElement.classList.toggle('dark', isDark);
                document.documentElement.dataset.theme = isDark
                  ? ${JSON.stringify(DARK_THEME)}
                  : ${JSON.stringify(LIGHT_THEME)};
              } catch (e) {}
            `,
          }}
        />

        {/* Structured Data for SEO */}
        <JsonLd data={organizationJsonLd()} />
        <JsonLd data={websiteJsonLd()} />

        <LocaleProvider locale={locale} globalData={globalData}>
          <ThemeProvider>
            <RouteShell>{children}</RouteShell>
          </ThemeProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
