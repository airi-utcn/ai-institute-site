/** Shared category badge colour map for resources. */
export const RESOURCE_CATEGORY_STYLES = {
  resource: "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300",
  tool: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
  software: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
  documentation: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300",
  api: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
  library: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300",
  framework: "bg-pink-100 text-pink-800 dark:bg-pink-900/30 dark:text-pink-300",
  learning: "bg-teal-100 text-teal-800 dark:bg-teal-900/30 dark:text-teal-300",
  other: "bg-gray-100 text-gray-800 dark:bg-gray-800/50 dark:text-gray-300",
};

export function getResourceCategoryStyle(category) {
  return RESOURCE_CATEGORY_STYLES[category] || RESOURCE_CATEGORY_STYLES.other;
}
