import { expect, it } from "vitest";
import {
  appendSearchPage,
  searchResultSchema,
} from "@/lib/search/result-schema";
it("keeps existing order and removes repeated items between pages", () => {
  expect(
    appendSearchPage([{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }]),
  ).toEqual([{ id: "a" }, { id: "b" }, { id: "c" }]);
});
it("rejects malformed search payloads and bounds pages", () => {
  expect(
    searchResultSchema.safeParse({
      waves: [{ id: "x" }],
      nextCursor: null,
      total: 1,
      source: "database",
    }).success,
  ).toBe(false);
  expect(
    searchResultSchema.safeParse({
      waves: [],
      nextCursor: null,
      total: 0,
      source: "database",
    }).success,
  ).toBe(true);
});
