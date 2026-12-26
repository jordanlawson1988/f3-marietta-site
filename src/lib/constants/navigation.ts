/**
 * The site's pages, as the menu and the footer both list them. One list, so
 * the two cannot disagree: the footer used to link three pages the menu did
 * not have and leave out three it did. The logo is the link home.
 */

export type NavLink = { name: string; href: string };
export type NavDropdown = { name: string; children: NavLink[] };
export type NavItem = NavLink | NavDropdown;

export function isDropdown(item: NavItem): item is NavDropdown {
  return "children" in item;
}

export const NAV_ITEMS: NavItem[] = [
  { name: "New Here", href: "/new-here" },
  { name: "Workouts", href: "/workouts" },
  { name: "Backblasts", href: "/backblasts" },
  { name: "Stats", href: "/stats" },
  { name: "About", href: "/about" },
  {
    name: "Resources",
    children: [
      { name: "F3 Terms", href: "/glossary" },
      { name: "FAQ", href: "/faq" },
      { name: "Beatdown Builder", href: "/beatdown-builder" },
    ],
  },
  { name: "Contact", href: "/contact" },
];

/** Every link in menu order, dropdowns opened out. */
export function flattenNav(items: NavItem[]): NavLink[] {
  return items.flatMap((item) => (isDropdown(item) ? item.children : [item]));
}

export const FOOTER_LINKS: NavLink[] = flattenNav(NAV_ITEMS);
