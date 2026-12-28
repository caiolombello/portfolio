export interface TagCount {
  key: string;
  count: number;
}

/** Tags of the given posts, most used first. */
export function countTags(posts: { tags: string[] }[]): TagCount[] {
  const counts = new Map<string, TagCount>();
  for (const post of posts) {
    for (const tag of post.tags) {
      const key = tag.toLowerCase();
      counts.set(key, { key, count: (counts.get(key)?.count ?? 0) + 1 });
    }
  }
  return Array.from(counts.values()).sort(
    (a, b) => b.count - a.count || a.key.localeCompare(b.key),
  );
}

/** The tag in the URL, or undefined when no post uses it. */
export function parseActiveTag(
  search: string,
  tags: TagCount[],
): string | undefined {
  const requested = new URLSearchParams(search).get("tag")?.toLowerCase();
  return tags.some((tag) => tag.key === requested) ? requested : undefined;
}

export function filterByTag<T extends { tags: string[] }>(
  posts: T[],
  active: string | undefined,
): T[] {
  if (!active) return posts;
  return posts.filter((post) =>
    post.tags.some((tag) => tag.toLowerCase() === active),
  );
}
