"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useUrlSearch } from "@/hooks/use-url-search";
import { countTags, filterByTag, parseActiveTag } from "@/lib/blog-filter";
import { getCopy } from "@/lib/locale/copy";
import { getLocalizedInstitutionalPath } from "@/lib/navigation";
import { POSTS_PER_PAGE, countPages, slicePage } from "@/lib/pagination";
import type { SiteLocale } from "@/lib/request-locale";
import { cn } from "@/lib/utils";

interface BlogIndexProps {
  locale: SiteLocale;
  page: number;
  /** Every post, with its list item already rendered on the server. */
  posts: { tags: string[]; item: ReactNode }[];
}

/** Post list filtered by the `?tag=` in the URL. */
export function BlogIndex({ locale, page, posts }: BlogIndexProps) {
  const { search, observer } = useUrlSearch();
  const copy = getCopy(locale);
  const blogPath = getLocalizedInstitutionalPath("/blog", locale);
  const tags = countTags(posts);
  const active = parseActiveTag(search, tags);
  const visible = filterByTag(posts, active);
  const totalPages = countPages(visible.length, POSTS_PER_PAGE);
  // The server only knows the unfiltered page count.
  const current = Math.min(page, totalPages);
  const query = active ? `?tag=${encodeURIComponent(active)}` : "";

  const chip = (selected: boolean) =>
    cn(
      "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-mono text-xs transition-colors",
      selected
        ? "border-foreground bg-foreground text-background"
        : "border-border/80 bg-card/60 text-muted-foreground hover:border-foreground/25 hover:text-foreground",
    );

  return (
    <>
      {observer}
      {tags.length > 0 && (
        <nav aria-label={copy.blog.filterLabel} className="mt-10">
          <ul className="flex flex-wrap gap-2">
            <li>
              <Link
                href={blogPath}
                scroll={false}
                aria-current={!active ? "page" : undefined}
                className={chip(!active)}
              >
                {copy.blog.all}
              </Link>
            </li>
            {tags.map(({ key, count }) => (
              <li key={key}>
                <Link
                  href={`${blogPath}?tag=${encodeURIComponent(key)}`}
                  scroll={false}
                  aria-current={active === key ? "page" : undefined}
                  className={chip(active === key)}
                >
                  #{key}
                  <span className="opacity-60">{count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <div className="mt-10">
        {visible.length > 0 ? (
          <ul className="divide-y divide-border/80 border-y border-border/80">
            {slicePage(visible, current, POSTS_PER_PAGE).map(
              (post) => post.item,
            )}
          </ul>
        ) : (
          <p className="rounded-2xl border border-dashed p-12 text-center text-muted-foreground">
            {copy.blog.empty}
          </p>
        )}
      </div>
      {totalPages > 1 && (
        <nav
          className="mt-10 flex items-center justify-between border-t border-border/70 pt-6"
          aria-label={locale === "en" ? "Pagination" : "Paginação"}
        >
          {current > 1 ? (
            <Link
              href={`${getLocalizedInstitutionalPath(current === 2 ? "/blog" : `/blog/page/${current - 1}`, locale)}${query}`}
              className="rounded-full border border-border/80 px-4 py-2 text-sm font-medium transition-colors hover:border-foreground/25"
            >
              {locale === "en" ? "Previous" : "Anterior"}
            </Link>
          ) : (
            <span />
          )}
          {current < totalPages && (
            <Link
              href={`${getLocalizedInstitutionalPath(`/blog/page/${current + 1}`, locale)}${query}`}
              className="rounded-full border border-border/80 px-4 py-2 text-sm font-medium transition-colors hover:border-foreground/25"
            >
              {locale === "en" ? "Next" : "Próximo"}
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
