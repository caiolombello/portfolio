import { describe, expect, it } from "vitest";
import {
  getLocalizedInstitutionalPath,
  getMainNavigationItems,
  getRoutePathname,
} from "./navigation";

const translate = (key: string) => key;

describe("getMainNavigationItems", () => {
  it("omits the portfolio entry while the portfolio feature is disabled", () => {
    const items = getMainNavigationItems(translate, {
      portfolioEnabled: false,
    });

    expect(items.map(({ href }) => href)).toEqual([
      "/",
      "/resume",
      "/blog",
      "/newsletter",
      "/contact",
    ]);
  });

  it("keeps the portfolio entry available for future publication", () => {
    const items = getMainNavigationItems(translate, {
      portfolioEnabled: true,
    });

    expect(items.map(({ href }) => href)).toContain("/portfolio");
  });

  it("points English navigation to dedicated URLs", () => {
    const items = getMainNavigationItems(
      translate,
      { portfolioEnabled: false },
      "en",
    );

    expect(items.map(({ href }) => href)).toEqual([
      "/en",
      "/en/resume",
      "/en/blog",
      "/en/newsletter",
      "/en/contact",
    ]);
  });
});

describe("getLocalizedInstitutionalPath", () => {
  it("switches between the Portuguese and English institutional URLs", () => {
    expect(getLocalizedInstitutionalPath("/resume", "en")).toBe("/en/resume");
    expect(getLocalizedInstitutionalPath("/en/contact", "pt")).toBe("/contact");
    expect(getLocalizedInstitutionalPath("/en", "pt")).toBe("/");
    expect(getLocalizedInstitutionalPath("/newsletter", "en")).toBe(
      "/en/newsletter",
    );
  });

  it("keeps localized blog post slugs unchanged", () => {
    expect(getLocalizedInstitutionalPath("/blog/kubernetes-hpa.en", "en")).toBe(
      "/blog/kubernetes-hpa.en",
    );
  });

  it("localizes project detail URLs for direct visits and language switches", () => {
    expect(getLocalizedInstitutionalPath("/portfolio/falatrace", "en")).toBe(
      "/en/portfolio/falatrace",
    );
    expect(getLocalizedInstitutionalPath("/en/portfolio/falatrace", "pt")).toBe(
      "/portfolio/falatrace",
    );
  });
});

describe("getRoutePathname", () => {
  it("maps English post URLs to the route that renders them", () => {
    expect(getRoutePathname("/blog/post.en")).toBe("/en/blog/post.en");
    expect(getRoutePathname("/en/blog/post.en")).toBe("/en/blog/post.en");
  });

  it("keeps other URLs", () => {
    expect(getRoutePathname("/blog/post.pt")).toBe("/blog/post.pt");
    expect(getRoutePathname("/blog/page/2")).toBe("/blog/page/2");
  });
});
