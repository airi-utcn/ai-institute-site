import {
  FaFlask,
  FaUserTie,
  FaGraduationCap,
  FaGlobe,
  FaHandshake,
  FaTrophy,
  FaUsers,
  FaUserClock,
} from "react-icons/fa";

/**
 * Single source of truth for people role labels, icons and colours.
 *
 * Used by the People directory tabs/cards, the profile page badge and the
 * people graph so the same role never has different colours in different
 * views.
 */
export const PEOPLE_ROLE_CONFIGS = {
  all: {
    label: "All",
    labelRo: "Toate",
    singularLabel: "People",
    singularLabelRo: "Oameni",
    icon: null,
    color: "bg-primary-100 text-primary-800 dark:bg-primary-900/40 dark:text-primary-300 border-primary-200 dark:border-primary-800",
    chipColor: "bg-primary-600 hover:bg-primary-700",
  },
  researcher: {
    label: "Researchers",
    labelRo: "Cercetători",
    singularLabel: "Researcher",
    singularLabelRo: "Cercetător",
    icon: FaFlask,
    color: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 border-blue-200 dark:border-blue-800",
    chipColor: "bg-blue-600 hover:bg-blue-700",
  },
  staff: {
    label: "Staff",
    labelRo: "Personal",
    singularLabel: "Staff",
    singularLabelRo: "Personal",
    icon: FaUserTie,
    color: "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300 border-purple-200 dark:border-purple-800",
    chipColor: "bg-purple-600 hover:bg-purple-700",
  },
  student: {
    label: "Students",
    labelRo: "Studenți",
    singularLabel: "Student",
    singularLabelRo: "Student",
    icon: FaGraduationCap,
    color: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border-amber-200 dark:border-amber-800",
    chipColor: "bg-amber-600 hover:bg-amber-700",
  },
  visiting: {
    label: "Visitors",
    labelRo: "Vizitatori",
    singularLabel: "Visitor",
    singularLabelRo: "Vizitator",
    icon: FaGlobe,
    color: "bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-300 border-teal-200 dark:border-teal-800",
    chipColor: "bg-teal-600 hover:bg-teal-700",
  },
  external: {
    label: "External",
    labelRo: "Externi",
    singularLabel: "External collaborator",
    singularLabelRo: "Colaborator extern",
    icon: FaHandshake,
    color: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300 border-rose-200 dark:border-rose-800",
    chipColor: "bg-rose-600 hover:bg-rose-700",
  },
  alumni: {
    label: "Alumni",
    labelRo: "Absolvenți",
    singularLabel: "Alumnus",
    singularLabelRo: "Absolvent",
    icon: FaTrophy,
    color: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800",
    chipColor: "bg-indigo-600 hover:bg-indigo-700",
  },
  former: {
    label: "Former Researchers",
    labelRo: "Cercetători foști",
    singularLabel: "Former Researcher",
    singularLabelRo: "Cercetător fost",
    icon: FaUserClock,
    color: "bg-slate-100 text-slate-700 dark:bg-slate-800/60 dark:text-slate-300 border-slate-200 dark:border-slate-700",
    chipColor: "bg-slate-600 hover:bg-slate-700",
  },
  team: {
    label: "Teams",
    labelRo: "Echipe",
    singularLabel: "Team",
    singularLabelRo: "Echipă",
    icon: FaUsers,
    color: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
    chipColor: "bg-emerald-600 hover:bg-emerald-700",
  },
};

export function getPersonRoleConfig(type, fallback = "staff") {
  return PEOPLE_ROLE_CONFIGS[type] || PEOPLE_ROLE_CONFIGS[fallback] || PEOPLE_ROLE_CONFIGS.staff;
}

export function getPersonRoleLabel(type, locale = "en", { singular = false, fallback = "staff" } = {}) {
  const config = getPersonRoleConfig(type, fallback);
  const ro = String(locale || "en").toLowerCase().startsWith("ro");
  if (singular) {
    return ro
      ? config.singularLabelRo || config.labelRo || config.singularLabel || config.label
      : config.singularLabel || config.label;
  }
  return ro ? config.labelRo || config.label : config.label;
}
