import { getPersonRoleConfig, getPersonRoleLabel } from "@/lib/peopleRoles";

/**
 * Role badge for people. Uses the shared role colour map so directory cards
 * and profile pages render the same role colour.
 */
export default function PersonRoleBadge({
  type,
  person,
  label,
  locale = "en",
  showIcon = true,
  size = "md",
  className = "",
}) {
  const resolvedType = person?.isFormerResearcher ? "former" : type || person?.type;
  const config = getPersonRoleConfig(resolvedType || "researcher");
  const Icon = config.icon;
  const text =
    label ||
    getPersonRoleLabel(resolvedType || "researcher", locale, { fallback: "researcher" });

  const sizeClasses = {
    sm: "gap-1.5 px-2 py-0.5 text-xs",
    md: "gap-2 px-3 py-1 text-sm",
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border font-medium whitespace-nowrap ${sizeClasses[size] || sizeClasses.md} ${config.color} ${className}`.trim()}
    >
      {showIcon && Icon && (
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{text}</span>
    </span>
  );
}
