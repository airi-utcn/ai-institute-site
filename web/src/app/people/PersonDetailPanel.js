"use client";

import { useEffect } from "react";
import Link from "next/link";
import { FaTimes } from "react-icons/fa";
import { getPersonInitials } from "@/components/shared/PersonAvatar";
import { formatUi } from "@/lib/peopleUi";

// Side drawer shown when a person node is selected. Pure presentational.
export default function PersonDetailPanel({
  node,
  neighbors = [],
  onClose,
  onSelectNeighbor,
  ui,
  locale = "en",
}) {
  useEffect(() => {
    if (!node) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [node, onClose]);

  if (!node) return null;

  const subtypeLabel =
    locale === "ro" ? node.subtypeLabelRo || node.subtypeLabel : node.subtypeLabel;
  const initials = getPersonInitials(node.name) || "?";

  return (
    <aside
      aria-label={ui?.personDetails || "Person details"}
      className="absolute inset-y-0 right-0 z-20 flex w-full max-w-sm flex-col overflow-y-auto border-l border-white/10 bg-[#0e1320]/95 text-white shadow-2xl backdrop-blur-md [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.18)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[rgba(255,255,255,0.18)] max-md:fixed max-md:inset-0 max-md:z-50 max-md:h-dvh max-md:max-w-none"
    >
      <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-white/10 bg-[#0e1320]/95 p-5 backdrop-blur-md">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-bold text-[#0b0f17] ring-2 ring-white/20"
            style={{ backgroundColor: node.color || "#868e96" }}
            aria-hidden="true"
          >
            {initials}
          </span>
          <div className="min-w-0">
            <h2 className="break-words text-lg font-semibold leading-tight">
              {node.name}
            </h2>
            {node.title && (
              <p className="mt-1 text-sm text-white/75">{node.title}</p>
            )}
            {subtypeLabel && (
              <p className="mt-0.5 text-xs text-white/60">{subtypeLabel}</p>
            )}
            {node.departmentName && (
              <p className="mt-1 flex items-center gap-1.5 text-xs text-white/65">
                <span
                  className="inline-block h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: node.color }}
                  aria-hidden="true"
                />
                {node.departmentName}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded-md p-1.5 text-white/65 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
          aria-label={ui?.close || "Close"}
          title={ui?.close || "Close"}
        >
          <FaTimes className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 p-5 text-center">
        <Stat label={ui?.collaborators || "Collaborators"} value={node.degree ?? 0} />
        <Stat
          label={ui?.publications || "Publications"}
          value={node.publicationCount ?? 0}
        />
        <Stat label={ui?.projects || "Projects"} value={node.projectCount ?? 0} />
        <Stat label={ui?.teams || "Teams"} value={node.teamCount ?? 0} />
      </div>

      {node.projects?.length > 0 && (
        <Section title={ui?.projects || "Projects"}>
          <ul className="space-y-1">
            {node.projects.map((project) => (
              <li
                key={project.id ?? project.title}
                className="flex items-start gap-2 text-sm text-white/75"
              >
                <span
                  className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300/80"
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words">{project.title}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {node.teams?.length > 0 && (
        <Section title={ui?.teams || "Teams"}>
          <ul className="space-y-1">
            {node.teams.map((team) => (
              <li
                key={team.id ?? team.title}
                className="flex items-start gap-2 text-sm text-white/75"
              >
                <span
                  className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-sky-300/80"
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words">{team.title}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {neighbors.length > 0 && (
        <Section
          title={formatUi(ui?.directCollaborators || "Direct collaborators ({count})", {
            count: neighbors.length,
          })}
        >
          <ul className="space-y-0.5">
            {neighbors.map((neighbor) => (
              <li key={neighbor.id}>
                <button
                  type="button"
                  onClick={() => onSelectNeighbor?.(neighbor)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-white/75 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
                >
                  <span
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: neighbor.color }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{neighbor.name}</span>
                    {neighbor.title && (
                      <span className="block truncate text-[11px] text-white/65">
                        {neighbor.title}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {node.slug && (
        <div className="mt-auto border-t border-white/10 p-5">
          <Link
            href={`/people/${encodeURIComponent(node.slug)}`}
            aria-label={`${ui?.viewFullProfile || "View full profile"}: ${node.name}`}
            className="inline-flex w-full items-center justify-center rounded-lg bg-amber-300 px-4 py-2.5 text-sm font-semibold text-[#0b0f17] transition-colors hover:bg-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1320]"
          >
            {ui?.viewFullProfile || "View full profile →"}
          </Link>
        </div>
      )}
    </aside>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-md bg-white/5 py-2">
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      <div className="text-[11px] uppercase tracking-wide text-white/60">
        {label}
      </div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div className="border-t border-white/10 p-5">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-white/60">
        {title}
      </h3>
      {children}
    </div>
  );
}
