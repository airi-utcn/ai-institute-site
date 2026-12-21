/**
 * ARIA tabs keyboard navigation helper.
 *
 * Attach to each `role="tab"` button:
 *   onKeyDown={(event) => handleTabListKeyDown(event, onSelect)}
 * and give each tab a `data-tab-id` value matching the id passed to onSelect.
 */
export function handleTabListKeyDown(event, onSelect) {
  const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
  if (!keys.includes(event.key)) return;

  const tablist = event.currentTarget.closest('[role="tablist"]');
  if (!tablist) return;

  const tabs = Array.from(
    tablist.querySelectorAll('[role="tab"]:not([disabled])')
  );
  if (!tabs.length) return;

  const currentIndex = tabs.indexOf(event.currentTarget);
  if (currentIndex < 0) return;

  let nextIndex = currentIndex;
  if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
  if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
  if (event.key === "Home") nextIndex = 0;
  if (event.key === "End") nextIndex = tabs.length - 1;

  event.preventDefault();
  const nextTab = tabs[nextIndex];
  nextTab.focus();
  const nextId = nextTab.dataset.tabId;
  if (nextId && typeof onSelect === "function") onSelect(nextId);
}
