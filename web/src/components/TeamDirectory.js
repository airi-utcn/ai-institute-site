"use client";

import { useId } from "react";
import Link from "next/link";
import {
  FaBuilding,
  FaChevronDown,
  FaProjectDiagram,
  FaStar,
  FaUsers,
} from "react-icons/fa";
import PersonAvatar from "@/components/shared/PersonAvatar";
import PersonChip from "@/components/shared/PersonChip";
import RichMarkdown from "@/components/shared/RichMarkdown";
import { useLocale } from "@/context/LocaleContext";
import { getPhaseColorClasses } from "@/lib/projectPhase";
import { getTeamUi, normalizeTeamMarkdown } from "@/lib/teamUi";
import {
  getOrderedTeamMembers,
  getTeamDepartmentLabel,
  getTeamKey,
  getTeamLeads,
} from "@/app/people/teamFilters";

function getPhaseLabel(teamUi, phase) {
  if (!phase) return "";
  return teamUi[`phases.${String(phase).toLowerCase()}`] || phase;
}

function getPersonImage(person, staffLookup) {
  const slug = person?.slug || "";
  const staffInfo = slug ? staffLookup?.[slug] : null;
  return {
    image: staffInfo?.image || person?.image,
    imageSrcSet: staffInfo?.imageSrcSet || person?.imageSrcSet,
  };
}

function TeamDirectoryRow({
  team,
  isOpen,
  onToggleTeam,
  staffLookup,
  teamUi,
}) {
  const locale = useLocale();
  const generatedId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const panelId = `team-panel-${generatedId}`;
  const orderedMembers = getOrderedTeamMembers(team);
  const leads = getTeamLeads(team)
    .map((member) => member?.person?.name)
    .filter(Boolean);
  const department = getTeamDepartmentLabel(team);
  const projects = team?.projects || [];
  const uniquePhases = Array.from(
    new Set(projects.map((project) => project?.phase).filter(Boolean))
  );
  const phasePreview = uniquePhases.slice(0, 2);
  const avatarMembers = orderedMembers.slice(0, 3);
  const leadNames =
    leads.length > 1 ? `${leads[0]} +${leads.length - 1}` : leads[0] || "";

  return (
    <li className="group/row">
      <button
        type="button"
        onClick={() => onToggleTeam(getTeamKey(team))}
        aria-expanded={isOpen}
        aria-controls={panelId}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 dark:hover:bg-gray-800/50 sm:px-5"
      >
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-semibold leading-snug text-gray-900 dark:text-white sm:text-base">
            {team.name}
          </span>
          {(leadNames || department || team.subtitle) && (
            <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
              {leadNames && (
                <span className="inline-flex min-w-0 items-center gap-1">
                  <FaStar
                    className="h-2.5 w-2.5 shrink-0 text-yellow-500"
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    <span className="sr-only">{teamUi.lead}: </span>
                    <span className="font-medium text-gray-700 dark:text-gray-300">
                      {leadNames}
                    </span>
                  </span>
                </span>
              )}
              {department && (
                <span className="inline-flex min-w-0 items-center gap-1">
                  <FaBuilding
                    className="h-3 w-3 shrink-0 text-gray-400"
                    aria-hidden="true"
                  />
                  <span className="truncate">{department}</span>
                </span>
              )}
              {team.subtitle && (
                <span className="min-w-0 truncate">{team.subtitle}</span>
              )}
            </span>
          )}
        </span>

        {avatarMembers.length > 0 && (
          <span
            className="hidden shrink-0 items-center -space-x-2 sm:flex"
            aria-hidden="true"
          >
            {avatarMembers.map((member, index) => {
              const person = member?.person || {};
              const { image, imageSrcSet } = getPersonImage(person, staffLookup);
              return (
                <PersonAvatar
                  key={person.id || person.slug || index}
                  src={image}
                  srcSet={imageSrcSet}
                  name={person.name}
                  size={26}
                  sizes="26px"
                  className="rounded-full ring-2 ring-white dark:ring-gray-900"
                  initialsClassName="text-[9px]"
                />
              );
            })}
          </span>
        )}

        <span className="flex shrink-0 items-center gap-2.5 text-xs text-gray-500 dark:text-gray-400 sm:gap-3">
          <span
            className="inline-flex items-center gap-1"
            title={`${orderedMembers.length} ${teamUi.members}`}
          >
            <FaUsers
              className="h-3 w-3 shrink-0 text-primary-500"
              aria-hidden="true"
            />
            <span className="font-medium text-gray-700 dark:text-gray-300">
              {orderedMembers.length}
            </span>
            <span className="sr-only">
              {orderedMembers.length} {teamUi.members}
            </span>
          </span>
          <span
            className="inline-flex items-center gap-1"
            title={`${projects.length} ${teamUi.projects}`}
          >
            <FaProjectDiagram
              className="h-3 w-3 shrink-0 text-primary-500"
              aria-hidden="true"
            />
            <span className="font-medium text-gray-700 dark:text-gray-300">
              {projects.length}
            </span>
            <span className="sr-only">
              {projects.length} {teamUi.projects}
            </span>
          </span>
          {phasePreview.length > 0 && (
            <span className="hidden items-center gap-1 lg:inline-flex">
              {phasePreview.map((phase) => (
                <span
                  key={phase}
                  className={`whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${getPhaseColorClasses(phase)}`}
                >
                  {getPhaseLabel(teamUi, phase)}
                </span>
              ))}
            </span>
          )}
        </span>

        <FaChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-gray-400 transition-transform duration-200 ${
            isOpen ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      <div id={panelId} hidden={!isOpen}>
        {isOpen && (
          <div className="border-t border-gray-100 bg-gray-50/70 px-4 py-4 dark:border-gray-800 dark:bg-gray-950/40 sm:px-5 sm:py-5">
            {team.description && (
              <RichMarkdown
                content={normalizeTeamMarkdown(team.description)}
                className="prose prose-sm mb-4 max-w-none text-gray-600 dark:prose-invert dark:text-gray-300 prose-p:my-1.5 prose-headings:my-2"
              />
            )}

            <div className="grid gap-5 lg:grid-cols-5">
              <section aria-labelledby={`${panelId}-members`} className="min-w-0 lg:col-span-3">
                <h2
                  id={`${panelId}-members`}
                  className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400"
                >
                  <FaUsers
                    className="h-3.5 w-3.5 text-primary-500"
                    aria-hidden="true"
                  />
                  <span>
                    {teamUi.members} ({orderedMembers.length})
                  </span>
                </h2>
                {orderedMembers.length > 0 ? (
                  <div className="grid grid-cols-1 gap-0.5 sm:grid-cols-2">
                    {orderedMembers.map((member, index) => {
                      const person = member?.person || {};
                      const personSlug = person.slug || member?.slug || "";
                      const { image, imageSrcSet } = getPersonImage(
                        person,
                        staffLookup
                      );
                      return (
                        <PersonChip
                          key={person.id || personSlug || index}
                          person={person}
                          role={member?.role}
                          isLead={member?.isLead}
                          image={image}
                          imageSrcSet={imageSrcSet}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {teamUi.noMembers}
                  </p>
                )}
              </section>

              <section aria-labelledby={`${panelId}-projects`} className="min-w-0 lg:col-span-2">
                <h2
                  id={`${panelId}-projects`}
                  className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400"
                >
                  <FaProjectDiagram
                    className="h-3.5 w-3.5 text-primary-500"
                    aria-hidden="true"
                  />
                  <span>
                    {teamUi.projects} ({projects.length})
                  </span>
                </h2>
                {projects.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {projects.map((project, index) => {
                      const phaseClass = getPhaseColorClasses(
                        project.phase || "planned"
                      );
                      return (
                        <span key={project.id || project.slug || index}>
                          {project.slug ? (
                            <Link
                              href={`/research/projects/${encodeURIComponent(project.slug)}`}
                              className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primary-700 transition-colors hover:bg-primary-100 dark:bg-primary-900/20 dark:text-primary-300 dark:hover:bg-primary-900/40"
                            >
                              <span className="min-w-0 break-words">
                                {project.title}
                              </span>
                              {project.phase && (
                                <span
                                  className={`shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${phaseClass}`}
                                >
                                  {getPhaseLabel(teamUi, project.phase)}
                                </span>
                              )}
                            </Link>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                              <span>{project.title}</span>
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {teamUi.noProjects}
                  </p>
                )}
              </section>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

export default function TeamDirectory({
  teams = [],
  expandedTeamKey = "",
  onToggleTeam,
  staffLookup = {},
  ui,
}) {
  const locale = useLocale();
  const teamUi = getTeamUi(locale);

  return (
    <ul
      className="card divide-y divide-gray-100 overflow-hidden dark:divide-gray-800"
      aria-label={ui?.teamsListLabel || "Teams directory"}
    >
      {teams.map((team) => {
        const key = getTeamKey(team);
        return (
          <TeamDirectoryRow
            key={key}
            team={team}
            isOpen={Boolean(key) && expandedTeamKey === key}
            onToggleTeam={onToggleTeam}
            staffLookup={staffLookup}
            teamUi={teamUi}
          />
        );
      })}
    </ul>
  );
}
