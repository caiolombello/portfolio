import Link from "next/link";
import { notFound } from "next/navigation";
import { Search } from "lucide-react";
import { ContactCta } from "@/components/site/contact-cta";
import { ProjectCard } from "@/components/site/project-card";
import { SectionHeader } from "@/components/site/section-header";
import { fill, getCopy } from "@/lib/locale/copy";
import { getLocalizedInstitutionalPath } from "@/lib/navigation";
import { getCurrentRequestLocale } from "@/lib/request-locale-server";
import { getPerson, getProjects } from "@/lib/site-data";
import { cn } from "@/lib/utils";

const PROJECTS_PER_PAGE = 18;
const FORM_ID = "project-filters";

export interface ProjectIndexSearchParams {
  category?: string | string[];
  q?: string | string[];
  technology?: string | string[];
}

interface ProjectIndexProps {
  searchParams: ProjectIndexSearchParams;
  page: number;
}

/** Project list with filters, shared by the first page and /portfolio/page/N. */
export async function ProjectIndex({ searchParams, page }: ProjectIndexProps) {
  const { category, q, technology } = searchParams;
  const locale = await getCurrentRequestLocale();
  const copy = getCopy(locale);
  const [projects, person] = await Promise.all([
    getProjects(locale),
    getPerson(locale),
  ]);

  const categories = Array.from(
    new Set(projects.map((project) => project.category).filter(Boolean)),
  ).map((key) => ({
    key,
    label: copy.projects.categories[key] ?? key,
    count: projects.filter((project) => project.category === key).length,
  }));
  const requested = Array.isArray(category) ? category[0] : category;
  const active = categories.some((item) => item.key === requested)
    ? requested
    : undefined;
  const query = (Array.isArray(q) ? q[0] : q)?.trim() ?? "";
  const technologies = Array.from(
    new Set(projects.flatMap((project) => project.technologies)),
  ).sort((a, b) => a.localeCompare(b));
  const selectedTechnologies = (
    Array.isArray(technology) ? technology : technology ? [technology] : []
  ).filter((value) => technologies.includes(value));
  const isFiltered = Boolean(
    active || query || selectedTechnologies.length > 0,
  );

  const filtered = projects.filter(
    (project) =>
      (!active || project.category === active) &&
      (!selectedTechnologies.length ||
        selectedTechnologies.some((value) =>
          project.technologies.includes(value),
        )) &&
      (!query ||
        `${project.title} ${project.tagline} ${project.summary} ${project.technologies.join(" ")}`
          .toLowerCase()
          .includes(query.toLowerCase())),
  );
  const totalPages = Math.max(
    1,
    Math.ceil(filtered.length / PROJECTS_PER_PAGE),
  );
  if (!Number.isInteger(page) || page < 1 || page > totalPages) notFound();
  const visible = filtered.slice(
    (page - 1) * PROJECTS_PER_PAGE,
    page * PROJECTS_PER_PAGE,
  );

  const filterHref = (path: string, nextCategory = active) => {
    const parameters = new URLSearchParams();
    if (nextCategory) parameters.set("category", nextCategory);
    if (query) parameters.set("q", query);
    selectedTechnologies.forEach((value) =>
      parameters.append("technology", value),
    );
    const suffix = parameters.toString();
    return `${getLocalizedInstitutionalPath(path, locale)}${suffix ? `?${suffix}` : ""}`;
  };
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
      <div className="relative isolate overflow-hidden">
        <div
          aria-hidden="true"
          className="bg-grid mask-radial-top pointer-events-none absolute inset-0 -z-10"
        />
        <div className="container pb-8 pt-12 lg:pt-16">
          <SectionHeader
            as="h1"
            eyebrow={fill(copy.projects.count, { count: projects.length })}
            title={copy.projects.title}
            description={copy.projects.description}
          />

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
                  const selected = (active ?? "") === item.key;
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

            <form
              id={FORM_ID}
              key={JSON.stringify([active, query, selectedTechnologies])}
              action={getLocalizedInstitutionalPath("/portfolio", locale)}
              method="get"
              role="search"
              className="relative w-full shrink-0 lg:w-72"
            >
              {active && <input type="hidden" name="category" value={active} />}
              <input
                type="search"
                name="q"
                defaultValue={query}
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
            </form>
          </div>

          <details
            key={selectedTechnologies.join()}
            className="mt-4"
            open={selectedTechnologies.length > 0}
          >
            <summary className="inline-flex min-h-8 cursor-pointer items-center text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              {copy.projects.technologyFilter}
              {selectedTechnologies.length > 0 &&
                ` (${selectedTechnologies.length})`}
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
                    defaultChecked={selectedTechnologies.includes(value)}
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
            {visible.map((project, index) => (
              <li key={project.id}>
                <ProjectCard
                  project={project}
                  headingLevel="h2"
                  priority={index < 3}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {totalPages > 1 && (
        <nav
          className="container flex items-center justify-between gap-4 pb-8"
          aria-label={copy.projects.pagination}
        >
          {page > 1 ? (
            <Link href={pageHref(page - 1)} rel="prev" className={pageLink}>
              {copy.projects.previousPage}
            </Link>
          ) : (
            <span />
          )}
          <span className="font-mono text-xs text-muted-foreground">
            {page} / {totalPages}
          </span>
          {page < totalPages ? (
            <Link href={pageHref(page + 1)} rel="next" className={pageLink}>
              {copy.projects.nextPage}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
      <ContactCta locale={locale} person={person} />
    </>
  );
}
