import { cookies } from "next/headers";

export const DEFAULT_LOCALE = "en";

/**
 * Read the active locale from the NEXT_LOCALE cookie in a server component.
 * Client components should keep using `useLocale()` from LocaleContext.
 */
export async function getLocale() {
  const cookieStore = await cookies();
  return cookieStore.get("NEXT_LOCALE")?.value || DEFAULT_LOCALE;
}
