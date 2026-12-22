"use client";

import Link from "next/link";
import PersonAvatar from "@/components/shared/PersonAvatar";
import { useLocale } from "@/context/LocaleContext";
import { getTeamUi } from "@/lib/teamUi";

/**
 * Reusable PersonChip component for displaying a team member or person
 * with avatar, name, role/title, and lead indicator.
 */
export default function PersonChip({ person, role, isLead, image, imageSrcSet, namePrefix }) {
  const locale = useLocale();
  const ui = getTeamUi(locale);
  const slug = person?.slug;
  const name = person?.name || (person?.firstName ? `${person.firstName} ${person.lastName || ""}`.trim() : "");
  const title = person?.title || "";
  const avatarUrl = image || person?.image || person?.portrait?.url || "/people/Basic_avatar_image.png";
  const roleText = (role || title).toLowerCase();
  const roleMentionsLead = /lead|chair|coordinator|coordonator|șef|sef/.test(roleText);

  const inner = (
    <div
      className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 ${
        slug ? "hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer group" : ""
      }`}
    >
      <div className="relative shrink-0">
        <PersonAvatar
          src={avatarUrl}
          srcSet={imageSrcSet || (!image ? person?.imageSrcSet : '') || undefined}
          name={name}
          size={40}
          sizes="40px"
          fallbackImage="/people/Basic_avatar_image.png"
          className="rounded-full ring-2 ring-white dark:ring-gray-800 shadow-sm"
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p
            className={`break-words text-sm font-semibold leading-snug text-gray-900 dark:text-white ${
              slug ? "group-hover:text-primary-600 dark:group-hover:text-accent-400 transition-colors" : ""
            }`}
          >
            {namePrefix ? `${namePrefix} ${name}` : name}
          </p>
          {isLead && !roleMentionsLead && (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary-200/70 bg-primary-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary-700 dark:border-primary-800/70 dark:bg-primary-900/25 dark:text-primary-300"
              title={ui.lead}
            >
              <span className="h-1 w-1 rounded-full bg-primary-500" aria-hidden="true" />
              {ui.leadShort}
            </span>
          )}
        </div>
        {(role || title) && (
          <p className="break-words text-xs leading-snug text-gray-500 dark:text-gray-400">
            {role || title}
          </p>
        )}
      </div>
    </div>
  );

  return slug ? <Link href={`/people/${encodeURIComponent(slug)}`}>{inner}</Link> : inner;
}
