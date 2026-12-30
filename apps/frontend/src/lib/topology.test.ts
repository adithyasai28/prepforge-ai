import { expect, test } from "bun:test";
import { starter, capacity } from "./topology";
test("parallel APIs share a database bottleneck", () => {
  expect(capacity(starter)).toBe(800);
  expect(capacity(starter, 3)).toBe(500);
  expect(capacity(starter, 5)).toBe(0);
  expect(
    capacity({ ...starter, links: [...starter.links, [3, 2], [4, 3]] }),
  ).toBe(800);
  expect(capacity({ ...starter, links: [] })).toBe(0);
});
