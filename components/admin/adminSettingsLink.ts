// A link that opens the dashboard with Admin Settings on one tab, such as the Playground's exit.
export const ADMIN_TAB_PARAM = 'admin-tab';

const LINKABLE_TABS = ['playground'] as const;
export type LinkableAdminTab = (typeof LINKABLE_TABS)[number];

export const adminSettingsHref = (tab: LinkableAdminTab): string =>
  `/?${ADMIN_TAB_PARAM}=${tab}`;

/** The tab a link asked for, or null when the URL names none we open. */
export const readAdminTabParam = (search: string): LinkableAdminTab | null => {
  const tab = new URLSearchParams(search).get(ADMIN_TAB_PARAM);
  return LINKABLE_TABS.find((t) => t === tab) ?? null;
};

/** Drops the param so a reload or Back doesn't reopen Admin Settings. */
export const clearAdminTabParam = (): void => {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(ADMIN_TAB_PARAM)) return;
  url.searchParams.delete(ADMIN_TAB_PARAM);
  window.history.replaceState(window.history.state, '', url);
};
