export const PROJECTS_PER_PAGE = 18;

export interface FilterableProject {
  category: string;
  technologies: string[];
  searchText: string;
}

export interface ProjectFilters {
  category?: string;
  query: string;
  technologies: string[];
}

/** Filters in the URL; values that match no project are dropped. */
export function parseProjectFilters(
  search: string,
  projects: FilterableProject[],
): ProjectFilters {
  const parameters = new URLSearchParams(search);
  const category = parameters.get("category");
  return {
    category:
      category && projects.some((project) => project.category === category)
        ? category
        : undefined,
    query: parameters.get("q")?.trim() ?? "",
    technologies: parameters
      .getAll("technology")
      .filter((value) =>
        projects.some((project) => project.technologies.includes(value)),
      ),
  };
}

export function filterProjects<T extends FilterableProject>(
  projects: T[],
  { category, query, technologies }: ProjectFilters,
): T[] {
  return projects.filter(
    (project) =>
      (!category || project.category === category) &&
      (!technologies.length ||
        technologies.some((value) => project.technologies.includes(value))) &&
      (!query ||
        project.searchText.toLowerCase().includes(query.toLowerCase())),
  );
}

/** Query string for the filters, with its leading "?" when not empty. */
export function projectFilterQuery({
  category,
  query,
  technologies,
}: ProjectFilters): string {
  const parameters = new URLSearchParams();
  if (category) parameters.set("category", category);
  if (query) parameters.set("q", query);
  technologies.forEach((value) => parameters.append("technology", value));
  const suffix = parameters.toString();
  return suffix ? `?${suffix}` : "";
}
