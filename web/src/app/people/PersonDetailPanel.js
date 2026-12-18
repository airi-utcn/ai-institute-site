"use client";

import Link from "next/link";
import { formatUi } from "@/lib/peopleUi";

// Side panel shown when a person node is clicked. Pure presentational.
export default function PersonDetailPanel({
  node,
  neighbors = [],
  onClose,
  onSelectNeighbor,
  ui,
  locale = "en",
}) {
  if (!node) return null;

  const subtypeLabel =
    locale === "ro" ? node.subtypeLabelRo || node.subtypeLabel : node.subtypeLabel;

  return (
    <aside className="absolute top-0 right-0 z-20 h-full w-full overflow-y-auto border-l border-white/10 bg-[#0e1320]/95 backdrop-blur-sm text-white shadow-2xl sm:max-w-sm">
      <div className="flex items-start justify-between gap-3 p-5 border-b border-white/10">
        <div>
          <div className="flex items-center gap-2">
            <span
              className="inline-block h-3 w-3 rounded-full"
              style={{ backgroundColor: node.color }}
            />
            <h2 className="text-lg font-semibold leading-tight">{node.name}</h2>
          </div>
          {node.title && (
            <p className="mt-1 text-sm text-white/75">{node.title}</p>
          )}
          {subtypeLabel && (
            <p className="mt-0.5 text-xs text-white/70">{subtypeLabel}</p>
          )}
          {node.departmentName && (
            <p className="mt-0.5 text-xs text-white/65">{node.departmentName}</p>
          )}
        </div>
        <button
          onClick={onClose}
          className="rounded px-2 py-1 text-white/70 hover:bg-white/10 hover:text-white"
          aria-label={ui?.close || "Close"}
        >
          ✕
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 p-5 text-center">
        <Stat label={ui?.collaborators || "Collaborators"} value={node.degree} />
        <Stat label={ui?.publications || "Publications"} value={node.publicationCount} />
        <Stat label={ui?.projects || "Projects"} value={node.projectCount} />
        <Stat label={ui?.teams || "Teams"} value={node.teamCount} />
      </div>

      {node.projects?.length > 0 && (
        <Section title={ui?.projects || "Projects"}>
          <ul className="space-y-1">
            {node.projects.map((p) => (
              <li key={p.id} className="text-sm text-white/70">
                {p.title}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {node.teams?.length > 0 && (
        <Section title={ui?.teams || "Teams"}>
          <ul className="space-y-1">
            {node.teams.map((t) => (
              <li key={t.id} className="text-sm text-white/70">
                {t.title}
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
          <ul className="space-y-1">
            {neighbors.map((n) => (
              <li key={n.id}>
                <button
                  onClick={() => onSelectNeighbor?.(n)}
                  className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm text-white/70 hover:bg-white/10"
                >
                  <span
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: n.color }}
                  />
                  {n.name}
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {node.slug && (
        <div className="p-5">
          <Link
            href={`/people/${encodeURIComponent(node.slug)}`}
            aria-label={`${ui?.viewFullProfile || "View full profile"}: ${node.name}`}
            className="inline-block rounded-md bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/20"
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
      <div className="text-xl font-semibold">{value}</div>
      <div className="text-[11px] uppercase tracking-wide text-white/65">{label}</div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div className="border-t border-white/10 p-5">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-white/65">
        {title}
      </h3>
      {children}
    </div>
  );
}
