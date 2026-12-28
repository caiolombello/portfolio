import { describe, expect, it } from "vitest";

import {
  countPages,
  extraPageNumbers,
  parsePageNumber,
  slicePage,
} from "./pagination";

describe("parsePageNumber", () => {
  it("accepts canonical positive integers", () => {
    expect(parsePageNumber("2")).toBe(2);
    expect(parsePageNumber("12")).toBe(12);
  });

  it("rejects partial and non-canonical values", () => {
    expect(parsePageNumber("2abc")).toBeNull();
    expect(parsePageNumber("02")).toBeNull();
    expect(parsePageNumber("1.5")).toBeNull();
  });
});

describe("page slicing", () => {
  it("counts at least one page", () => {
    expect(countPages(0, 9)).toBe(1);
    expect(countPages(9, 9)).toBe(1);
    expect(countPages(10, 9)).toBe(2);
  });

  it("lists only the pages after the first", () => {
    expect(extraPageNumbers(9, 9)).toEqual([]);
    expect(extraPageNumbers(19, 9)).toEqual(["2", "3"]);
  });

  it("returns the items of one page", () => {
    expect(slicePage([1, 2, 3, 4, 5], 2, 2)).toEqual([3, 4]);
  });
});
