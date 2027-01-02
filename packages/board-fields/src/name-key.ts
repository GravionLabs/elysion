/** What two names have to share to be the same name: upper and lower case and spaces around `/` make no difference. */
export function nameKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replaceAll(/\s*\/\s*/g, '/');
}
