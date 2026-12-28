"use client";

import type { ReactNode } from "react";
import Form from "next/form";
import Link from "next/link";
import { Search } from "lucide-react";
import { useUrlSearch } from "@/hooks/use-url-search";
import { fill, getCopy } from "@/lib/locale/copy";
import { getLocalizedInstitutionalPath } from "@/lib/navigation";
import { countPages, slicePage } from "@/lib/pagination";
import {
  PROJECTS_PER_PAGE,
  filterProjects,
  parseProjectFilters,
  projectFilterQuery,
  type FilterableProject,
} from "@/lib/project-filters";
import type { SiteLocale } from "@/lib/request-locale";
import { cn } from "@/lib/utils";

const FORM_ID = "project-filters";

interface ProjectBrowserProps {
  locale: SiteLocale;
  page: number;
  /** Every project, with its card already rendered on the server. */
  projects: (FilterableProject & { id: string; card: ReactNode })[];
  /** Page header, shown above the filters. */
  children: ReactNode;
}

/** Project list filtered by the `category`, `q` and `technology` in the URL. */
export function ProjectBrowser({
  locale,
  page,
  projects,
  children,
}: ProjectBrowserProps) {
  const { search, observer } = useUrlSearch();
  const copy = getCopy(locale);
  const filters = parseProjectFilters(search, projects);
  const isFiltered = projectFilterQuery(filters) !== "";

  const categories = Array.from(
    new Set(projects.map((project) => project.category).filter(Boolean)),
  ).map((key) => ({
    key,
    label: copy.projects.categories[key] ?? key,
    count: projects.filter((project) => project.category === key).length,
  }));
  const technologies = Array.from(
    new Set(projects.flatMap((project) => project.technologies)),
  ).sort((a, b) => a.localeCompare(b));

  const filtered = filterProjects(projects, filters);
  const totalPages = countPages(filtered.length, PROJECTS_PER_PAGE);
  // The server only knows the unfiltered page count.
  const current = Math.min(page, totalPages);
  const visible = slicePage(filtered, current, PROJECTS_PER_PAGE);

  const filterHref = (path: string, category = filters.category) =>
    `${getLocalizedInstitutionalPath(path, locale)}${projectFilterQuery({ ...filters, category })}`;
  const pageHref = (target: number) =>
    filterHref(target === 1 ? "/portfolio" : `/portfolio/page/${target}`);

  const chip = (selected: boolean) =>
    cn(
      "inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium transition-colors",
      selected
        ? "border-foreground bg-foreground text-background"
        : "border-border bg-card/60 text-muted-foreground hover:border-foreground/25 hover:text-foreground",
    );
  const pageLink =
    "inline-flex h-11 items-center rounded-full border bg-card/70 px-5 text-sm font-semibold transition-colors hover:border-foreground/25";

  return (
    <>
      {observer}
      <div className="relative isolate overflow-hidden">
        <div
          aria-hidden="true"
          className="bg-grid mask-radial-top pointer-events-none absolute inset-0 -z-10"
        />
        <div className="container pb-8 pt-12 lg:pt-16">
          {children}

          <div className="mt-8 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <nav aria-label={copy.projects.filterLabel}>
              <ul className="flex flex-wrap gap-2">
                {[
                  {
                    key: "",
                    label: copy.projects.all,
                    count: projects.length,
                  },
                  ...categories,
                ].map((item) => {
                  const selected = (filters.category ?? "") === item.key;
                  return (
                    <li key={item.key || "all"}>
                      <Link
                        href={filterHref("/portfolio", item.key)}
                        scroll={false}
                        aria-current={selected ? "page" : undefined}
                        className={chip(selected)}
                      >
                        {item.label}
                        <span className="font-mono text-xs">{item.count}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>

            <Form
              id={FORM_ID}
              key={JSON.stringify(filters)}
              action={getLocalizedInstitutionalPath("/portfolio", locale)}
              scroll={false}
              role="search"
              className="relative w-full shrink-0 lg:w-72"
            >
              {filters.category && (
                <input type="hidden" name="category" value={filters.category} />
              )}
              <input
                type="search"
                name="q"
                defaultValue={filters.query}
                aria-label={copy.projects.search}
                placeholder={copy.projects.search}
                className="h-11 w-full rounded-full border border-input bg-card/60 pl-4 pr-12 text-base placeholder:text-muted-foreground sm:text-sm"
              />
              <button
                type="submit"
                aria-label={copy.projects.searchSubmit}
                className="absolute right-1 top-1 inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>
            </Form>
          </div>

          <details
            key={filters.technologies.join()}
            className="mt-4"
            open={filters.technologies.length > 0}
          >
            <summary className="inline-flex min-h-8 cursor-pointer items-center text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              {copy.projects.technologyFilter}
              {filters.technologies.length > 0 &&
                ` (${filters.technologies.length})`}
            </summary>
            <fieldset className="mt-3 flex flex-wrap gap-2">
              <legend className="sr-only">
                {copy.projects.technologyFilter}
              </legend>
              {technologies.map((value) => (
                <label
                  key={value}
                  className="inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-full border px-3 text-xs text-muted-foreground transition-colors hover:text-foreground has-[:checked]:border-foreground/40 has-[:checked]:text-foreground"
                >
                  <input
                    type="checkbox"
                    name="technology"
                    value={value}
                    form={FORM_ID}
                    defaultChecked={filters.technologies.includes(value)}
                    className="accent-primary"
                  />
                  {value}
                </label>
              ))}
            </fieldset>
            <button
              type="submit"
              form={FORM_ID}
              className="mt-4 inline-flex h-10 items-center rounded-full border bg-card/70 px-5 text-sm font-semibold transition-colors hover:border-foreground/25"
            >
              {copy.projects.applyFilters}
            </button>
          </details>

          {isFiltered && (
            <p className="mt-4 flex flex-wrap items-center gap-x-4 text-sm text-muted-foreground">
              <span role="status">
                {fill(copy.projects.results, {
                  count: filtered.length,
                  total: projects.length,
                })}
              </span>
              <Link
                href={getLocalizedInstitutionalPath("/portfolio", locale)}
                className="link-underline inline-flex min-h-8 items-center font-medium text-foreground"
              >
                {copy.projects.clearFilters}
              </Link>
            </p>
          )}
        </div>
      </div>

      <section className="container pb-8">
        {visible.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-12 text-center text-muted-foreground">
            {copy.projects.empty}
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {visible.map((project) => (
              <li key={project.id}>{project.card}</li>
            ))}
          </ul>
        )}
      </section>

      {totalPages > 1 && (
        <nav
          className="container flex items-center justify-between gap-4 pb-8"
          aria-label={copy.projects.pagination}
        >
          {current > 1 ? (
            <Link href={pageHref(current - 1)} rel="prev" className={pageLink}>
              {copy.projects.previousPage}
            </Link>
          ) : (
            <span />
          )}
          <span className="font-mono text-xs text-muted-foreground">
            {current} / {totalPages}
          </span>
          {current < totalPages ? (
            <Link href={pageHref(current + 1)} rel="next" className={pageLink}>
              {copy.projects.nextPage}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </>
  );
}
