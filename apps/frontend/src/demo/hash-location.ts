/**
 * The address bar for `PAGE_LOCATION` with routes in the hash: a new hash alone does not load the page again, which "Reload"
 * after a part that could not be loaded is for (#1241).
 */
export function hashLocation(
  page: Pick<Location, 'assign' | 'reload' | 'href'>,
): Pick<Location, 'assign' | 'reload' | 'href'> {
  return {
    get href() {
      return page.href;
    },
    assign: (address) => {
      page.assign(address);
      page.reload();
    },
    reload: () => page.reload(),
  };
}
