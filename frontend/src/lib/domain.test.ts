import { expect, it } from "vitest";
import { canRestore, localDay, money, moveBefore, nextStates } from "./domain";
it("preserves every digit in signed dashboard currency totals", () => {
  expect(money("-12000000000000001")).toContain("-12.000.000.000.000.001");
});
it("includes the exact restoration deadline", () => {
  const stamp = "2026-01-01T03:00:00Z";
  expect(canRestore(stamp, Date.parse(stamp) + 86400000)).toBe(true);
  expect(canRestore(stamp, Date.parse(stamp) + 86400001)).toBe(false);
});
it("moves only known New IDs and preserves every ID", () => {
  expect(moveBefore(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
  expect(moveBefore(["a", "b"], "x", "a")).toEqual(["a", "b"]);
});
it("uses the business day at a UTC date boundary", () =>
  expect(localDay("2026-01-01T18:00:00Z")).toBe("2026-01-02"));
it("offers delivery only from transit", () =>
  expect(
    Object.keys(nextStates).filter((s) =>
      nextStates[s as keyof typeof nextStates].includes("DELIVERED"),
    ),
  ).toEqual(["IN_TRANSIT"]));
