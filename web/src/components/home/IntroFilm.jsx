"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FaPlay, FaTimes } from "react-icons/fa";
import { useFocusTrap } from "@/lib/useFocusTrap";

const POSTER = "/homepage/intro-film-poster.jpg";
const FILM = "/media/Intro-film.mp4";
const DURATION = "1:51";

const COPY = {
  en: {
    eyebrow: "The AIRi film",
    title: "See the institute in motion",
    description:
      "From the labs and lecture halls to the people behind the research — a short film from the inauguration of the Artificial Intelligence Research Institute.",
    meta: `${DURATION} · with sound`,
    cta: "Watch the film",
    playLabel: `Watch the film (1 min 51 s)`,
    dialogLabel: "AIRi inauguration film",
    caption: "Official inauguration of the Artificial Intelligence Research Institute",
    close: "Close film",
    fallback: "Your browser does not support HTML5 video.",
  },
  ro: {
    eyebrow: "Filmul AIRi",
    title: "Vezi institutul în mișcare",
    description:
      "De la laboratoare și săli de curs la oamenii din spatele cercetării — un scurt film realizat cu ocazia inaugurării Institutului de Cercetare în Inteligență Artificială.",
    meta: `${DURATION} · cu sunet`,
    cta: "Urmărește filmul",
    playLabel: `Urmărește filmul (1 min 51 s)`,
    dialogLabel: "Filmul inaugurării AIRi",
    caption: "Inaugurarea oficială a Institutului de Cercetare în Inteligență Artificială",
    close: "Închide filmul",
    fallback: "Browserul tău nu suportă video HTML5.",
  },
};

/**
 * Click-to-play homepage film.
 *
 * Only a ~52 KB poster is rendered with the page. The video element is not
 * mounted until the visitor opens the dialog, so the 9 MB film never competes
 * with the hero or the initial load.
 */
export default function IntroFilm({ locale = "en" }) {
  const t = COPY[locale] || COPY.en;
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const titleId = useId();
  const dialogTitleId = useId();

  useEffect(() => {
    setMounted(true);
  }, []);

  const close = useCallback(() => setOpen(false), []);

  useFocusTrap({
    active: open && mounted,
    containerRef: panelRef,
    initialFocusRef: closeRef,
    onEscape: close,
    stopPropagationOnEscape: true,
  });

  return (
    <section
      aria-labelledby={titleId}
      className="bg-[#f5f0e6] dark:bg-[#121110]"
    >
      <div className="page-container pt-0 pb-12 sm:pb-16">
        <div className="grid items-center gap-8 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] md:gap-12">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#7a5c17] dark:text-amber-200/90">
              {t.eyebrow}
            </p>
            <h2
              id={titleId}
              className="heading-2 mt-3 text-[#1c1917] dark:text-[#f7f2e6]"
            >
              {t.title}
            </h2>
            <div
              className="mt-4 h-1 w-16 rounded-full bg-accent-400"
              aria-hidden="true"
            />
            <p className="mt-5 text-base sm:text-lg leading-relaxed text-[#57534e] dark:text-gray-300">
              {t.description}
            </p>
            <p className="mt-4 text-sm text-[#7a5c17] dark:text-amber-200/80">
              {t.meta}
            </p>
            <button
              type="button"
              className="btn-primary mt-6"
              aria-haspopup="dialog"
              onClick={() => setOpen(true)}
            >
              <FaPlay className="mr-2 h-3 w-3" aria-hidden="true" />
              {t.cta}
            </button>
          </div>

          <button
            type="button"
            className="group relative block w-full overflow-hidden rounded-2xl text-left ring-1 ring-black/10 shadow-[0_30px_60px_-30px_rgba(64,45,20,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#f5f0e6] dark:ring-white/15 dark:focus-visible:ring-offset-[#121110]"
            aria-label={t.playLabel}
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
          >
            <span className="relative block aspect-video w-full bg-[#05090f]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={POSTER}
                width="848"
                height="480"
                alt=""
                loading="lazy"
                decoding="async"
                className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
              />
              <span
                className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/0 to-black/0"
                aria-hidden="true"
              />
              <span
                className="absolute inset-0 flex items-center justify-center"
                aria-hidden="true"
              >
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary-600/95 text-white shadow-2xl ring-4 ring-white/30 backdrop-blur-sm transition-transform duration-300 group-hover:scale-110 sm:h-20 sm:w-20">
                  <FaPlay className="ml-1 h-5 w-5 sm:h-6 sm:w-6" />
                </span>
              </span>
              <span className="absolute bottom-3 right-3 rounded-md bg-black/70 px-2 py-1 font-mono text-xs text-white backdrop-blur-sm sm:bottom-4 sm:right-4">
                {DURATION}
              </span>
            </span>
          </button>
        </div>
      </div>

      {mounted &&
        open &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm sm:p-6"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) close();
            }}
          >
            <div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={dialogTitleId}
              className="relative w-full max-w-5xl overflow-hidden rounded-2xl border border-white/10 bg-black text-white shadow-2xl"
            >
              <button
                ref={closeRef}
                type="button"
                onClick={close}
                aria-label={t.close}
                className="absolute right-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/70 text-white transition hover:bg-black/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                <FaTimes aria-hidden="true" />
              </button>
              <video
                className="block aspect-video w-full bg-black"
                controls
                autoPlay
                playsInline
                preload="auto"
                poster={POSTER}
              >
                <source src={FILM} type="video/mp4" />
                {t.fallback}
              </video>
              <p
                id={dialogTitleId}
                className="border-t border-white/10 px-4 py-3 text-xs text-white/70 sm:px-5 sm:text-sm"
              >
                {t.caption}
              </p>
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
}
