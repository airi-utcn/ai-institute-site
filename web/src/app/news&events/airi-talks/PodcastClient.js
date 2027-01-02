"use client";

import { useRef, useState } from "react";
import { FaExternalLinkAlt, FaMicrophone, FaPlay } from "react-icons/fa";
import { EmptyState } from "@/components/shared/States";
import { formatMediumDate } from "@/lib/formatDate";
import { parsePlaylistId } from "@/lib/podcast";

const COPY = {
  en: {
    title: "AIRi Talks",
    subtitle: "The podcast of the AIRi institute: research, academic life, industry and student life, in conversation.",
    latest: "Latest episode",
    nowPlaying: "Now playing",
    episodes: "All episodes",
    transcript: "Transcript",
    watch: "Watch on YouTube",
    playlist: "Full playlist on YouTube",
    empty: "No episodes have been published yet.",
    play: "Play",
  },
  ro: {
    title: "AIRi Talks",
    subtitle: "Podcastul institutului AIRi: cercetare, viață academică, industrie și viață de student, în dialog.",
    latest: "Cel mai recent episod",
    nowPlaying: "Episod selectat",
    episodes: "Toate episoadele",
    transcript: "Transcriere",
    watch: "Vezi pe YouTube",
    playlist: "Playlistul complet pe YouTube",
    empty: "Momentan nu sunt publicate episoade.",
    play: "Redă",
  },
};

export default function PodcastClient({ pageData, playlistUrl, episodes, locale }) {
  const copy = locale === "ro" ? COPY.ro : COPY.en;
  const [selectedId, setSelectedId] = useState(episodes[0]?.videoId);
  const playerRef = useRef(null);
  const episode = episodes.find((item) => item.videoId === selectedId) || episodes[0];
  const playlistId = parsePlaylistId(playlistUrl);
  const formatDate = (value) => formatMediumDate(value, { locale });

  const select = (videoId) => {
    setSelectedId(videoId);
    playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="page-shell">
      <header className="border-b border-primary-100 bg-gradient-to-b from-primary-50 via-gray-50 to-gray-50 dark:border-gray-800 dark:from-gray-900 dark:via-gray-950 dark:to-gray-950">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
          <h1 className="heading-1 heading-accent">{pageData?.title || copy.title}</h1>
          <p className="text-body mt-4 max-w-2xl sm:text-lg">{pageData?.subtitle || copy.subtitle}</p>
          {playlistId && (
            <a
              href={`https://www.youtube.com/playlist?list=${playlistId}`}
              className="btn-primary mt-7 gap-2"
              target="_blank"
              rel="noopener noreferrer"
            >
              {copy.playlist}
              <FaExternalLinkAlt aria-hidden="true" className="shrink-0" />
            </a>
          )}
        </div>
      </header>

      {!episode ? (
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
          <EmptyState icon={FaMicrophone} title={copy.empty} />
        </div>
      ) : (
        <>
          <section
            ref={playerRef}
            aria-labelledby="podcast-episode-title"
            className="mx-auto max-w-6xl scroll-mt-24 px-4 py-10 sm:px-6 lg:px-8"
          >
            <p className="text-sm font-semibold uppercase tracking-wide text-primary-700 dark:text-primary-300">
              {episode.videoId === episodes[0].videoId ? copy.latest : copy.nowPlaying}
            </p>
            <h2 id="podcast-episode-title" className="heading-2 mt-2">{episode.title}</h2>
            {episode.published && (
              <time dateTime={episode.published} className="mt-1 block text-sm text-gray-500 dark:text-gray-400">
                {formatDate(episode.published)}
              </time>
            )}

            <div className="mt-6 aspect-video overflow-hidden rounded-2xl bg-black shadow-sm">
              <iframe
                key={episode.videoId}
                src={`https://www.youtube-nocookie.com/embed/${episode.videoId}`}
                title={episode.title}
                className="h-full w-full"
                allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>

            <a href={episode.url} target="_blank" rel="noopener noreferrer" className="link mt-4 inline-flex items-center gap-2 text-sm font-semibold">
              {copy.watch}
              <FaExternalLinkAlt aria-hidden="true" />
            </a>

            {episode.description && (
              <p className="text-body mt-4 max-w-3xl whitespace-pre-line">{episode.description}</p>
            )}

            {episode.transcript && (
              <details className="mt-6 rounded-2xl border border-gray-200 dark:border-gray-800">
                <summary className="cursor-pointer px-5 py-4 font-semibold">{copy.transcript}</summary>
                <div className="max-h-[32rem] overflow-y-auto border-t border-gray-200 px-5 py-4 dark:border-gray-800">
                  <p className="text-body whitespace-pre-line text-sm">{episode.transcript}</p>
                </div>
              </details>
            )}
          </section>

          {episodes.length > 1 && (
            <section aria-labelledby="podcast-episodes-title" className="mx-auto max-w-6xl px-4 pb-12 sm:px-6 lg:px-8">
              <h2 id="podcast-episodes-title" className="heading-2 mb-5">{copy.episodes}</h2>
              <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {episodes.map((item) => (
                  <li key={item.videoId}>
                    <button
                      type="button"
                      onClick={() => select(item.videoId)}
                      aria-current={item.videoId === episode.videoId ? "true" : undefined}
                      className="group block w-full overflow-hidden rounded-2xl border border-gray-200 text-left transition hover:border-primary-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 aria-[current=true]:border-primary-500 dark:border-gray-800"
                    >
                      <span className="relative block aspect-video bg-gray-100 dark:bg-gray-900">
                        {item.thumbnail && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover" />
                        )}
                        <span className="absolute inset-0 flex items-center justify-center bg-black/0 transition group-hover:bg-black/30">
                          <FaPlay aria-hidden="true" className="h-8 w-8 text-white opacity-0 transition group-hover:opacity-100" />
                        </span>
                      </span>
                      <span className="block p-4">
                        <span className="block font-semibold">
                          <span className="sr-only">{copy.play}: </span>
                          {item.title}
                        </span>
                        {item.published && (
                          <time dateTime={item.published} className="mt-1 block text-sm text-gray-500 dark:text-gray-400">
                            {formatDate(item.published)}
                          </time>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
