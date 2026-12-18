export const ADMIN_TAB_PARAM = 'admin-tab';

const LINKABLE_TABS = ['playground'] as const;
export type LinkableAdminTab = (typeof LINKABLE_TABS)[number];

export const adminSettingsHref = (tab: LinkableAdminTab): string =>
  `/?${ADMIN_TAB_PARAM}=${tab}`;

export const readAdminTabParam = (search: string): LinkableAdminTab | null => {
  const tab = new URLSearchParams(search).get(ADMIN_TAB_PARAM);
  return LINKABLE_TABS.find((t) => t === tab) ?? null;
};

export const clearAdminTabParam = (): void => {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(ADMIN_TAB_PARAM)) return;
  url.searchParams.delete(ADMIN_TAB_PARAM);
  window.history.replaceState(window.history.state, '', url);
};
