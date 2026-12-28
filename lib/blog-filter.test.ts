import { describe, expect, it } from "vitest";

import { countTags, filterByTag, parseActiveTag } from "./blog-filter";

const posts = [
  { slug: "a", tags: ["SRE"] },
  { slug: "b", tags: ["AWS", "sre"] },
];
const tags = countTags(posts);

describe("blog tag filter", () => {
  it("counts tags ignoring case, most used first", () => {
    expect(tags).toEqual([
      { key: "sre", count: 2 },
      { key: "aws", count: 1 },
    ]);
  });

  it("reads the tag from the URL and ignores unknown ones", () => {
    expect(parseActiveTag("tag=AWS", tags)).toBe("aws");
    expect(parseActiveTag("tag=nope", tags)).toBeUndefined();
    expect(parseActiveTag("", tags)).toBeUndefined();
  });

  it("filters posts by the active tag", () => {
    expect(filterByTag(posts, "aws").map(({ slug }) => slug)).toEqual(["b"]);
    expect(filterByTag(posts, undefined)).toEqual(posts);
  });
});
