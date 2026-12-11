const TABS = { '/chat': '/', '/dashboard': '/dashboard', '/activity': '/activity', '/budgets': '/budgets', '/settings': '/settings' } as const;

/** The tab that shows a web page's content, or null for a page only the web has. */
export function tabFor(href: string): (typeof TABS)[keyof typeof TABS] | null {
  const path = href.split(/[?#]/)[0];
  return Object.hasOwn(TABS, path) ? TABS[path as keyof typeof TABS] : null;
}
