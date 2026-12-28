import { describe, expect, it } from "vitest";

import {
  filterProjects,
  parseProjectFilters,
  projectFilterQuery,
} from "./project-filters";

const projects = [
  { category: "cli", technologies: ["Go", "AWS"], searchText: "Bornage AWS" },
  { category: "web", technologies: ["React"], searchText: "Portfolio site" },
  { category: "cli", technologies: ["Rust"], searchText: "FalaTrace" },
];
const filter = (search: string) =>
  filterProjects(projects, parseProjectFilters(search, projects)).map(
    (project) => project.searchText,
  );

describe("project filters", () => {
  it("keeps every project without filters or with unknown values", () => {
    expect(filter("")).toHaveLength(3);
    expect(filter("category=nope&technology=COBOL")).toHaveLength(3);
  });

  it("combines category, search and any of the technologies", () => {
    expect(filter("category=cli")).toEqual(["Bornage AWS", "FalaTrace"]);
    expect(filter("q=+aws+")).toEqual(["Bornage AWS"]);
    expect(filter("technology=React&technology=Rust")).toEqual([
      "Portfolio site",
      "FalaTrace",
    ]);
    expect(filter("category=web&technology=Rust")).toEqual([]);
  });

  it("writes the filters back to the URL", () => {
    const search = "?category=cli&q=a+b&technology=Go&technology=Rust";
    expect(projectFilterQuery(parseProjectFilters(search, projects))).toBe(
      search,
    );
    expect(projectFilterQuery({ query: "", technologies: [] })).toBe("");
  });
});
