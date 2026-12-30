import { expect, test } from "bun:test";
import { plan } from "../intelligence/plan";
test("plan prioritizes missing skills and varies practice", () => {
  const p = plan("Python and JavaScript engineering", ["Python"], "Amazon");
  expect(p.matched).toContain("Python");
  expect(p.sessions).toHaveLength(30);
  expect(p.sessions[0]?.objective).toContain("JavaScript");
  expect(p.sessions[6]?.category).toBe("HR");
  expect(JSON.stringify(p.sessions[6]?.config)).toContain("ownership");
});
