/** What two names have to share to be the same name: upper and lower case and spaces around `/` make no difference. */
export function nameKey(name: string): string {
  // Split and trim: an expression with blanks before the slash takes quadratic time on a long run of them (#1419).
  return name
    .toLowerCase()
    .split('/')
    .map((part) => part.trim())
    .join('/');
}
