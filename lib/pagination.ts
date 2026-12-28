export const POSTS_PER_PAGE = 9;

export function parsePageNumber(value: string): number | null {
  if (!/^[1-9]\d*$/.test(value)) return null;
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : null;
}

export function countPages(items: number, perPage: number): number {
  return Math.max(1, Math.ceil(items / perPage));
}

/** Pages after the first one, which lives at the section root. */
export function extraPageNumbers(items: number, perPage: number): string[] {
  return Array.from({ length: countPages(items, perPage) - 1 }, (_, index) =>
    String(index + 2),
  );
}

export function slicePage<T>(items: T[], page: number, perPage: number): T[] {
  return items.slice((page - 1) * perPage, page * perPage);
}
