/**
 * Pure pagination helpers shared by directory and profile lists.
 */

export function getTotalPages(totalItems, pageSize) {
  const total = Math.max(0, Number(totalItems) || 0);
  const size = Math.max(1, Number(pageSize) || 1);
  return Math.max(1, Math.ceil(total / size));
}

export function clampPage(page, totalPages) {
  const value = Number(page);
  const max = Math.max(1, Number(totalPages) || 1);
  if (!Number.isFinite(value)) return 1;
  return Math.min(Math.max(1, Math.trunc(value)), max);
}

export function getPageBounds(totalItems, page, pageSize) {
  const total = Math.max(0, Number(totalItems) || 0);
  const size = Math.max(1, Number(pageSize) || 1);
  const totalPages = getTotalPages(total, size);
  const currentPage = clampPage(page, totalPages);
  const startIndex = (currentPage - 1) * size;
  const endIndex = Math.min(total, startIndex + size);

  return {
    page: currentPage,
    totalPages,
    startIndex,
    endIndex,
    start: total ? startIndex + 1 : 0,
    end: endIndex,
  };
}

export function paginateItems(items = [], page = 1, pageSize = 10) {
  const list = Array.isArray(items) ? items : [];
  const bounds = getPageBounds(list.length, page, pageSize);
  return {
    ...bounds,
    items: list.slice(bounds.startIndex, bounds.endIndex),
  };
}

/**
 * Build a compact page list (numbers plus "ellipsis" markers) for navigation.
 */
export function getPaginationItems(page, totalPages) {
  const total = Math.max(1, Number(totalPages) || 1);
  const current = clampPage(page, total);

  if (total <= 7) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }

  const pages = new Set([1, total, current - 1, current, current + 1]);
  if (current <= 4) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
    pages.add(5);
  }
  if (current >= total - 3) {
    pages.add(total - 1);
    pages.add(total - 2);
    pages.add(total - 3);
    pages.add(total - 4);
  }

  const sorted = Array.from(pages)
    .filter((value) => value >= 1 && value <= total)
    .sort((a, b) => a - b);

  const result = [];
  sorted.forEach((value, index) => {
    const previous = sorted[index - 1];
    if (index > 0 && value - previous > 1) result.push("ellipsis");
    result.push(value);
  });

  return result;
}
