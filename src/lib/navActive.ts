/**
 * Is `href` the current nav item? On-demand ISR on Vercel renders the home
 * page with the pathname `/index`; the browser then hydrates it as `/`. Both
 * must give the same answer or React throws away the server HTML (error #418).
 */
export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/" || pathname === "/index";
  return pathname.startsWith(href);
}
