"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MotionConfig } from "framer-motion";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import DarkModeBubble from "@/components/DarkModeBubble";
import { useLocale } from "@/context/LocaleContext";

const FULLSCREEN_GRAPH_ROUTE = /^\/research\/paper-graph(\/|$)/;
const SKIP_LINK_CLASSES =
  "sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-gray-900 focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-primary-500 dark:focus:bg-gray-900 dark:focus:text-white";

export default function RouteShell({ children }) {
  const pathname = usePathname();
  const locale = useLocale();
  const isGraphRoute = FULLSCREEN_GRAPH_ROUTE.test(pathname || "");
  const skipLabel = locale === "ro" ? "Sari la conținutul principal" : "Skip to main content";

  if (isGraphRoute) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="relative min-h-screen w-full overflow-hidden bg-[#02050b] text-white">
          <a href="#main-content" className={SKIP_LINK_CLASSES}>
            {skipLabel}
          </a>
          <Link
            href="/"
            className="fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-full border border-amber-400/25 bg-slate-950/70 px-4 py-2 font-mono text-[10px] tracking-[0.28em] text-amber-100 shadow-lg shadow-black/30 backdrop-blur-md transition hover:border-amber-300/40 hover:bg-slate-900/80 hover:text-amber-50"
          >
            RETURN HOME
          </Link>
          <main id="main-content" tabIndex={-1} className="h-screen w-full focus:outline-none">
            {children}
          </main>
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <a href="#main-content" className={SKIP_LINK_CLASSES}>
        {skipLabel}
      </a>
      <Navbar />
      <main id="main-content" tabIndex={-1} className="flex-grow focus:outline-none">
        {children}
      </main>
      <DarkModeBubble />
      <Footer />
    </MotionConfig>
  );
}
